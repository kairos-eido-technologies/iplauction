import crypto from "node:crypto";
import type {
  AuctionEvent,
  AuctionLot,
  BidIncrementMode,
  FranchiseCode,
  Player,
  PlayingXISubmission,
  PublicRoomSnapshot,
  RoastLevel,
  RoomSettings,
  RoomThemeId,
  TradeProposal,
} from "@/types/auction";
import {
  ALL_BUILTIN_PLAYERS,
  getPlayersForPool,
  IPL_2027_RETAINED_BY_TEAM,
} from "@/data/players";
import { getPriceTierSet } from "@/data/ipl2027";
import { computeNextValidBidLakhs, formatCurrencyLakhs } from "@/lib/format";
import { parsePlayersCsv } from "@/lib/csv-import";
import {
  clearLotTimeout,
  clearTradeTimeout,
  getRoomRecord,
  refreshFastRoomState,
  saveBidRecordCAS,
  saveRoomRecord,
  scheduleLotTimeout,
  scheduleTradeTimeout,
  toPublicSnapshot,
  withRoomLock,
  type StoredMember,
  type StoredRoomRecord,
} from "@/lib/server/store";
import { evaluateTeamsDeterministic } from "@/lib/server/scoring-engine";
import { generateAICommentary } from "@/lib/server/ai-analyst";

function uid(): string {
  return crypto.randomUUID();
}

function generateRoomCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function nowIso(): string {
  return new Date().toISOString();
}

function buildPlayersMap(record: StoredRoomRecord): Map<string, Player> {
  const map = new Map<string, Player>();
  for (const p of ALL_BUILTIN_PLAYERS) map.set(p.id, p);
  for (const p of record.customPlayers) map.set(p.id, p);
  return map;
}

function applyOfficial2027RetentionsForMember(
  record: StoredRoomRecord,
  member: StoredMember
): void {
  // Remove previous pre-loaded retained entries for this member
  record.squads = record.squads.filter(
    (s) => !(s.memberId === member.id && s.isRetained)
  );

  if (
    record.settings.seasonPool === "ipl-2027-official" &&
    member.role === "player" &&
    member.franchiseCode
  ) {
    const teamInfo = IPL_2027_RETAINED_BY_TEAM[member.franchiseCode];
    if (teamInfo) {
      const auctionSpent = record.squads
        .filter((s) => s.memberId === member.id && !s.isRetained)
        .reduce((acc, s) => acc + s.purchasePriceLakhs, 0);
      member.purseRemainingLakhs = Math.max(
        0,
        teamInfo.purseRemainingLakhs - auctionSpent
      );
      for (const rp of teamInfo.players) {
        record.squads.push({
          id: uid(),
          memberId: member.id,
          franchiseCode: member.franchiseCode,
          playerId: rp.player.id,
          purchasePriceLakhs: rp.salaryLakhs,
          acquiredAt: nowIso(),
          isRetained: true,
        });
      }
      return;
    }
  }

  // Non-retention pool or spectator
  const auctionSpent = record.squads
    .filter((s) => s.memberId === member.id && !s.isRetained)
    .reduce((acc, s) => acc + s.purchasePriceLakhs, 0);
  member.purseRemainingLakhs = Math.max(
    0,
    record.settings.startingPurseLakhs - auctionSpent
  );
}

function pushEvent(
  record: StoredRoomRecord,
  event: Omit<AuctionEvent, "id" | "createdAt">
): void {
  record.events.unshift({
    id: uid(),
    createdAt: nowIso(),
    ...event,
  });
  if (record.events.length > 250) {
    record.events.length = 250;
  }
}

function pushSystemChat(
  record: StoredRoomRecord,
  content: string,
  franchiseCode: FranchiseCode | null = null
): void {
  record.chatMessages.push({
    id: uid(),
    memberId: null,
    senderName: "Auctioneer",
    senderRole: "system",
    franchiseCode,
    messageType: "system",
    content,
    gifUrl: null,
    createdAt: nowIso(),
  });
  if (record.chatMessages.length > 400) {
    record.chatMessages.shift();
  }
}

const AUTO_ADVANCE_DELAY_MS = 3500;
export const TRADE_WINDOW_MS = 180_000; // 3 minutes for pinned chat trades

function getMemberOpenTradeReservedCashLakhs(
  record: StoredRoomRecord,
  memberId: string,
  excludeTradeId?: string
): number {
  return (record.trades ?? [])
    .filter(
      (t) =>
        t.status === "open" &&
        t.proposerMemberId === memberId &&
        t.id !== excludeTradeId
    )
    .reduce((sum, t) => sum + (t.offerCashLakhs ?? 0), 0);
}

function getMemberLockedTradePlayerIds(
  record: StoredRoomRecord,
  memberId: string,
  excludeTradeId?: string
): Set<string> {
  const locked = new Set<string>();
  for (const t of record.trades ?? []) {
    if (
      t.status === "open" &&
      t.proposerMemberId === memberId &&
      t.id !== excludeTradeId
    ) {
      for (const pid of t.offerPlayerIds) locked.add(pid);
    }
  }
  return locked;
}

function describeTradeSide(
  playerIds: string[],
  cashLakhs: number,
  playerMap: Map<string, Player>
): string {
  const parts: string[] = [];
  if (playerIds.length > 0) {
    parts.push(playerIds.map((id) => playerMap.get(id)?.name ?? id).join(", "));
  }
  if (cashLakhs > 0) {
    parts.push(formatCurrencyLakhs(cashLakhs));
  }
  return parts.length > 0 ? parts.join(" + ") : "Nothing";
}

function expireTradesIfNeeded(record: StoredRoomRecord): boolean {
  const trades = record.trades ?? [];
  if (trades.length === 0) return false;
  const nowMs = Date.now();
  const playerMap = buildPlayersMap(record);
  let changed = false;

  for (const trade of trades) {
    if (trade.status === "open" && nowMs >= new Date(trade.expiresAt).getTime()) {
      trade.status = "expired";
      trade.resolvedAt = nowIso();
      changed = true;
      const offerSummary = describeTradeSide(
        trade.offerPlayerIds,
        trade.offerCashLakhs,
        playerMap
      );
      pushEvent(record, {
        eventType: "trade_expired",
        actorMemberId: trade.proposerMemberId,
        franchiseCode: trade.proposerFranchise,
        playerId: trade.offerPlayerIds[0] ?? null,
        amountLakhs: trade.offerCashLakhs || trade.requestCashLakhs || null,
        summary: `3m trade offer by ${trade.proposerFranchise} (${offerSummary}) expired and returned`,
      });
      pushSystemChat(
        record,
        `Trade expired (3:00): ${trade.proposerFranchise}'s offer (${offerSummary}) went unaccepted and returned cleanly back to ${trade.proposerFranchise}.`,
        trade.proposerFranchise
      );
    }
  }

  return changed;
}

function scheduleNextTradeExpiry(record: StoredRoomRecord): void {
  const openTrades = (record.trades ?? []).filter((t) => t.status === "open");
  if (openTrades.length === 0) {
    clearTradeTimeout(record.room.code);
    return;
  }
  const earliestMs = Math.min(
    ...openTrades.map((t) => new Date(t.expiresAt).getTime())
  );
  const delayMs = Math.max(150, earliestMs - Date.now() + 50);
  const code = record.room.code;
  scheduleTradeTimeout(code, delayMs, async () => {
    await withRoomLock(code, async () => {
      const latest = await getRoomRecord(code);
      if (!latest) return;
      const expired = expireTradesIfNeeded(latest);
      if (expired) {
        await saveRoomRecord(latest, "full");
        scheduleNextTradeExpiry(latest);
      }
    });
  });
}

function pickNextRandomLotIndexInCurrentSet(record: StoredRoomRecord): number {
  const pending = record.lots
    .map((lot, idx) => ({ lot, idx }))
    .filter(({ lot }) => lot.status === "pending");

  if (pending.length === 0) return -1;

  const withSetNo = pending.filter(({ lot }) => lot.setNo !== undefined);
  let candidates = pending;
  if (withSetNo.length > 0) {
    const minSetNo = Math.min(...withSetNo.map(({ lot }) => lot.setNo!));
    candidates = withSetNo.filter(({ lot }) => lot.setNo === minSetNo);
  }

  const chosen = candidates[Math.floor(Math.random() * candidates.length)];
  return chosen.idx;
}

function advanceToNextRandomLot(
  record: StoredRoomRecord,
  actorMemberId: string | null = null
): void {
  const nextIdx = pickNextRandomLotIndexInCurrentSet(record);
  if (nextIdx === -1) {
    clearLotTimeout(record.room.code);
    record.room.status = "completed";
    record.auction.lotStatus = "completed";
    record.auction.currentPlayerId = null;
    record.auction.timerEndsAt = null;
    record.auction.autoAdvanceAt = null;
    record.auction.version += 1;
    pushEvent(record, {
      eventType: "auction_completed",
      actorMemberId,
      franchiseCode: null,
      playerId: null,
      amountLakhs: null,
      summary: "All auction sets completed! Lock your Playing XI & Bench to trigger AI Rankings.",
    });
    pushSystemChat(
      record,
      "AUCTION COMPLETE! Every team: submit your Playing XI, Impact Player & Bench to auto-reveal AI Rankings!"
    );
  } else {
    record.room.status = "in_progress";
    activateLotAtIndex(record, nextIdx);
  }
}

function scheduleAutoAdvanceIfSettled(record: StoredRoomRecord): void {
  const code = record.room.code;
  if (
    record.room.status === "in_progress" &&
    (record.auction.lotStatus === "sold" || record.auction.lotStatus === "unsold") &&
    record.auction.autoAdvanceAt
  ) {
    const delayMs = new Date(record.auction.autoAdvanceAt).getTime() - Date.now();
    scheduleLotTimeout(code, Math.max(50, delayMs), async () => {
      await withRoomLock(code, async () => {
        const latest = await getRoomRecord(code);
        if (!latest) return;
        if (
          latest.room.status === "in_progress" &&
          (latest.auction.lotStatus === "sold" || latest.auction.lotStatus === "unsold")
        ) {
          advanceToNextRandomLot(latest, null);
          await saveRoomRecord(latest, "lot");
        }
      });
    });
  }
}

function scheduleAutoSettleIfActive(record: StoredRoomRecord): void {
  const code = record.room.code;
  if (
    record.room.status === "in_progress" &&
    record.auction.lotStatus === "bidding" &&
    record.auction.timerEndsAt
  ) {
    const remainingMs = new Date(record.auction.timerEndsAt).getTime() - Date.now();
    scheduleLotTimeout(code, Math.max(50, remainingMs), async () => {
      await withRoomLock(code, async () => {
        const latest = await getRoomRecord(code);
        if (!latest) return;
        const settled = settleLotIfExpired(latest);
        if (settled) {
          await saveRoomRecord(latest, "lot");
        }
      });
    });
  } else if (
    record.room.status === "in_progress" &&
    (record.auction.lotStatus === "sold" || record.auction.lotStatus === "unsold") &&
    record.auction.autoAdvanceAt
  ) {
    scheduleAutoAdvanceIfSettled(record);
  } else {
    clearLotTimeout(code);
  }
}

function finalizeCurrentLot(
  record: StoredRoomRecord,
  reason: "timer" | "all_passed"
): void {
  const playerMap = buildPlayersMap(record);
  const currentLot = record.lots[record.auction.currentLotIndex];
  if (!currentLot || record.auction.lotStatus !== "bidding") return;
  const player = playerMap.get(currentLot.playerId);
  const playerName = player?.name ?? currentLot.playerId;

  clearLotTimeout(record.room.code);

  if (
    record.auction.highestBidderMemberId &&
    record.auction.highestBidderFranchise
  ) {
    const winner = record.members.find(
      (m) => m.id === record.auction.highestBidderMemberId
    );
    const price = record.auction.currentBidLakhs;
    if (winner) {
      winner.purseRemainingLakhs = Math.max(0, winner.purseRemainingLakhs - price);
      record.squads.push({
        id: uid(),
        memberId: winner.id,
        franchiseCode: winner.franchiseCode!,
        playerId: currentLot.playerId,
        purchasePriceLakhs: price,
        acquiredAt: nowIso(),
      });
    }

    currentLot.status = "sold";
    currentLot.soldToMemberId = record.auction.highestBidderMemberId;
    currentLot.soldToFranchise = record.auction.highestBidderFranchise;
    currentLot.soldPriceLakhs = price;

    record.auction.lotStatus = "sold";
    record.auction.timerEndsAt = null;
    record.auction.pausedRemainingMs = null;
    record.auction.autoAdvanceAt = new Date(
      Date.now() + AUTO_ADVANCE_DELAY_MS
    ).toISOString();
    record.auction.version += 1;
    record.auction.lastTransitionNote = `${record.auction.highestBidderFranchise} won ${playerName} for ${formatCurrencyLakhs(price)}`;

    pushEvent(record, {
      eventType: "sold",
      actorMemberId: record.auction.highestBidderMemberId,
      franchiseCode: record.auction.highestBidderFranchise,
      playerId: currentLot.playerId,
      amountLakhs: price,
      summary: `${record.auction.highestBidderFranchise} won ${playerName} for ${formatCurrencyLakhs(price)}${reason === "all_passed" ? " (all rivals passed)" : ""}`,
    });
    pushSystemChat(
      record,
      `SOLD! ${record.auction.highestBidderFranchise} (${winner?.displayName ?? "Owner"}) won ${playerName} for ${formatCurrencyLakhs(price)}!`,
      record.auction.highestBidderFranchise
    );
  } else {
    currentLot.status = "unsold";
    record.auction.lotStatus = "unsold";
    record.auction.timerEndsAt = null;
    record.auction.pausedRemainingMs = null;
    record.auction.autoAdvanceAt = new Date(
      Date.now() + AUTO_ADVANCE_DELAY_MS
    ).toISOString();
    record.auction.version += 1;
    record.auction.lastTransitionNote = `${playerName} went UNSOLD`;

    pushEvent(record, {
      eventType: "unsold",
      actorMemberId: null,
      franchiseCode: null,
      playerId: currentLot.playerId,
      amountLakhs: null,
      summary: `${playerName} went UNSOLD`,
    });
    pushSystemChat(record, `UNSOLD — ${playerName} received no bids.`);
  }

  scheduleAutoAdvanceIfSettled(record);
}

function settleLotIfExpired(record: StoredRoomRecord): boolean {
  if (record.room.status !== "in_progress") {
    return false;
  }
  if (
    record.auction.lotStatus === "bidding" &&
    record.auction.timerEndsAt &&
    Date.now() >= new Date(record.auction.timerEndsAt).getTime()
  ) {
    finalizeCurrentLot(record, "timer");
    return true;
  }
  if (
    (record.auction.lotStatus === "sold" || record.auction.lotStatus === "unsold") &&
    record.auction.autoAdvanceAt &&
    Date.now() >= new Date(record.auction.autoAdvanceAt).getTime()
  ) {
    advanceToNextRandomLot(record, null);
    return true;
  }
  return false;
}

function activateLotAtIndex(record: StoredRoomRecord, index: number): boolean {
  const lot = record.lots[index];
  if (!lot) return false;

  const playerMap = buildPlayersMap(record);
  const player = playerMap.get(lot.playerId);
  const timerSec = lot.customTimerSec ?? record.settings.timerDurationSec;

  lot.status = "active";
  record.auction.currentLotIndex = index;
  record.auction.currentPlayerId = lot.playerId;
  record.auction.lotStatus = "bidding";
  record.auction.currentBidLakhs = 0;
  record.auction.highestBidderMemberId = null;
  record.auction.highestBidderFranchise = null;
  record.auction.timerDurationSec = timerSec;
  record.auction.timerEndsAt = new Date(Date.now() + timerSec * 1000).toISOString();
  record.auction.pausedRemainingMs = null;
  record.auction.autoAdvanceAt = null;
  record.auction.passedMemberIds = [];
  record.auction.version += 1;
  record.auction.lastTransitionNote = `Now up: ${player?.name ?? lot.playerId}`;

  const setTag = lot.setLabel ? `[${lot.setLabel}] ` : "";
  pushEvent(record, {
    eventType: "lot_started",
    actorMemberId: null,
    franchiseCode: null,
    playerId: lot.playerId,
    amountLakhs: lot.basePriceLakhs,
    summary: `${setTag}${player?.name ?? lot.playerId} is on the block (Base: ${formatCurrencyLakhs(lot.basePriceLakhs)})`,
  });
  pushSystemChat(
    record,
    `${setTag}Next player: ${player?.name ?? lot.playerId} (${player?.role ?? ""}) — Base Price ${formatCurrencyLakhs(lot.basePriceLakhs)}`
  );

  scheduleAutoSettleIfActive(record);
  return true;
}

function updateRoomReadyState(record: StoredRoomRecord): void {
  if (record.room.status === "waiting" || record.room.status === "ready") {
    const activePlayers = record.members.filter(
      (m) => !m.isKicked && m.role === "player" && m.franchiseCode
    );
    record.room.status = activePlayers.length >= 2 ? "ready" : "waiting";
  }
}

export async function createRoom(input: {
  roomName: string;
  hostDisplayName: string;
  hostFranchiseCode?: FranchiseCode | null;
  participantToken?: string;
  themeId?: RoomThemeId;
  settings: RoomSettings;
}): Promise<{ snapshot: PublicRoomSnapshot; participantToken: string; memberId: string }> {
  let code = generateRoomCode();
  while (await getRoomRecord(code)) {
    code = generateRoomCode();
  }

  const roomId = uid();
  const hostToken = input.participantToken || uid();
  const hostMemberId = uid();

  const poolPlayers = getPlayersForPool(
    input.settings.seasonPool,
    input.settings.auctionFormat,
    input.settings.basePriceMode
  );

  const lots: AuctionLot[] = poolPlayers.map((p, idx) => ({
    id: uid(),
    playerId: p.id,
    lotOrder: idx,
    basePriceLakhs: p.basePriceLakhs,
    customTimerSec: null,
    status: "pending",
    soldToMemberId: null,
    soldToFranchise: null,
    soldPriceLakhs: null,
    roundNumber: 1,
    setNo: p.setNo,
    setCode: p.setCode,
    setLabel: p.setLabel,
  }));

  const validHostFranchise =
    input.hostFranchiseCode &&
    input.settings.enabledFranchises.includes(input.hostFranchiseCode)
      ? input.hostFranchiseCode
      : null;

  const hostMember: StoredMember = {
    id: hostMemberId,
    participantToken: hostToken,
    displayName: input.hostDisplayName.trim(),
    role: validHostFranchise ? "player" : "spectator",
    franchiseCode: validHostFranchise,
    isHost: true,
    isKicked: false,
    isConnected: true,
    purseRemainingLakhs: input.settings.startingPurseLakhs,
    tradeCardsUsed: 0,
    joinedAt: nowIso(),
    lastSeenAt: nowIso(),
  };

  const normalizedSettings: RoomSettings = {
    ...input.settings,
    tradeCardsPerTeam: Math.max(
      0,
      Math.min(10, Math.round(input.settings.tradeCardsPerTeam ?? 3))
    ),
  };

  const record: StoredRoomRecord = {
    room: {
      id: roomId,
      code,
      name: input.roomName.trim(),
      hostToken,
      status: "waiting",
      themeId: input.themeId ?? "ipl-broadcast",
      isEntryLocked: false,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    },
    settings: normalizedSettings,
    members: [hostMember],
    auction: {
      currentLotIndex: 0,
      currentPlayerId: lots[0]?.playerId ?? null,
      lotStatus: "idle",
      currentBidLakhs: 0,
      highestBidderMemberId: null,
      highestBidderFranchise: null,
      timerDurationSec: normalizedSettings.timerDurationSec,
      timerEndsAt: null,
      pausedRemainingMs: null,
      autoAdvanceAt: null,
      passedMemberIds: [],
      version: 1,
      lastTransitionNote: "Room created. Waiting for franchises.",
    },
    lots,
    bids: [],
    events: [],
    squads: [],
    trades: [],
    submissions: [],
    evaluations: [],
    chatMessages: [],
    customPlayers: [],
    chatTimestamps: {},
  };

  pushEvent(record, {
    eventType: "room_created",
    actorMemberId: hostMemberId,
    franchiseCode: validHostFranchise,
    playerId: null,
    amountLakhs: null,
    summary: `${hostMember.displayName} created room "${record.room.name}"`,
  });
  pushSystemChat(
    record,
    `${hostMember.displayName} created the auction room. Share the invite link to bring in franchise owners!`
  );

  if (validHostFranchise) {
    applyOfficial2027RetentionsForMember(record, hostMember);
    pushSystemChat(
      record,
      `${validHostFranchise} has been claimed by ${hostMember.displayName}.`,
      validHostFranchise
    );
  }

  await saveRoomRecord(record);

  return {
    snapshot: toPublicSnapshot(record),
    participantToken: hostToken,
    memberId: hostMemberId,
  };
}

export async function getRoomSnapshot(
  code: string,
  participantToken?: string | null
): Promise<{
  snapshot: PublicRoomSnapshot;
  me: PublicRoomSnapshot["members"][number] | null;
}> {
  return withRoomLock(code, async () => {
    const record = await getRoomRecord(code);
    if (!record) {
      throw new Error("ROOM_NOT_FOUND");
    }

    const settled = settleLotIfExpired(record);
    const tradeExpired = expireTradesIfNeeded(record);
    if (settled || tradeExpired) {
      await saveRoomRecord(record, tradeExpired ? "full" : "lot");
    }

    const meStored = participantToken
      ? record.members.find((m) => m.participantToken === participantToken)
      : undefined;

    if (meStored) {
      meStored.lastSeenAt = nowIso();
      meStored.isConnected = true;
    }

    const snapshot = toPublicSnapshot(record);
    const me = meStored
      ? snapshot.members.find((m) => m.id === meStored.id) ?? null
      : null;

    return { snapshot, me };
  });
}

function hasPendingExpiry(record: StoredRoomRecord): boolean {
  const nowMs = Date.now();
  if (record.room.status === "in_progress") {
    if (
      record.auction.lotStatus === "bidding" &&
      record.auction.timerEndsAt &&
      nowMs >= new Date(record.auction.timerEndsAt).getTime()
    ) {
      return true;
    }
    if (
      (record.auction.lotStatus === "sold" ||
        record.auction.lotStatus === "unsold") &&
      record.auction.autoAdvanceAt &&
      nowMs >= new Date(record.auction.autoAdvanceAt).getTime()
    ) {
      return true;
    }
  }
  return (record.trades ?? []).some(
    (t) => t.status === "open" && nowMs >= new Date(t.expiresAt).getTime()
  );
}

export async function getRoomSnapshotConditional(input: {
  code: string;
  participantToken?: string | null;
  sinceVersion?: number;
  sinceUpdatedAt?: string | null;
}): Promise<
  | { unchanged: true; serverNow: string }
  | {
      unchanged: false;
      snapshot: PublicRoomSnapshot;
      me: PublicRoomSnapshot["members"][number] | null;
    }
> {
  if (input.sinceVersion !== undefined && input.sinceUpdatedAt) {
    const record = await getRoomRecord(input.code);
    if (!record) {
      throw new Error("ROOM_NOT_FOUND");
    }
    if (
      record.auction.version === input.sinceVersion &&
      record.room.updatedAt === input.sinceUpdatedAt &&
      !hasPendingExpiry(record)
    ) {
      return { unchanged: true, serverNow: nowIso() };
    }
  }

  const res = await getRoomSnapshot(input.code, input.participantToken);
  return { unchanged: false, ...res };
}

export async function joinOrUpdateMember(input: {
  code: string;
  participantToken?: string | null;
  displayName: string;
  role: "player" | "spectator";
  franchiseCode?: FranchiseCode | null;
}): Promise<{
  snapshot: PublicRoomSnapshot;
  participantToken: string;
  memberId: string;
}> {
  return withRoomLock(input.code, async () => {
    const record = await getRoomRecord(input.code);
    if (!record) throw new Error("Room not found");
    if (record.room.status === "closed") {
      throw new Error("This auction room has been closed by the host.");
    }

    const cleanName = input.displayName.trim();
    if (cleanName.length < 2 || cleanName.length > 28) {
      throw new Error("Display name must be between 2 and 28 characters.");
    }

    const existing = input.participantToken
      ? record.members.find((m) => m.participantToken === input.participantToken)
      : undefined;

    if (existing?.isKicked) {
      throw new Error("You were removed from this room by the host.");
    }

    if (!existing && record.room.isEntryLocked) {
      throw new Error("Room entry is currently locked by the host.");
    }

    const token = existing?.participantToken ?? input.participantToken ?? uid();

    // Determine role & franchise
    let targetRole: "player" | "spectator" = input.role;
    let targetFranchise: FranchiseCode | null = input.franchiseCode ?? null;

    const occupiedFranchises = new Set(
      record.members
        .filter((m) => !m.isKicked && m.id !== existing?.id && m.franchiseCode)
        .map((m) => m.franchiseCode!)
    );

    const availableFranchises = record.settings.enabledFranchises.filter(
      (fc) => !occupiedFranchises.has(fc)
    );

    if (targetRole === "player") {
      if (!targetFranchise) {
        if (availableFranchises.length === 0) {
          targetRole = "spectator";
        } else {
          throw new Error("Please select an available IPL franchise.");
        }
      } else {
        if (!record.settings.enabledFranchises.includes(targetFranchise)) {
          throw new Error("Selected franchise is not enabled in this room.");
        }
        if (occupiedFranchises.has(targetFranchise)) {
          throw new Error(`${targetFranchise} is already occupied by another owner.`);
        }
      }
    } else {
      targetFranchise = null;
    }

    if (existing) {
      // Prevent changing franchise once auction has already purchased players for that member
      const memberHasPurchases = record.squads.some(
        (s) => s.memberId === existing.id && !s.isRetained
      );
      if (memberHasPurchases && existing.franchiseCode !== targetFranchise) {
        throw new Error("Cannot switch franchises after purchasing players.");
      }

      const prevFranchise = existing.franchiseCode;
      existing.displayName = cleanName;
      existing.role = targetRole;
      existing.franchiseCode = targetFranchise;
      existing.isConnected = true;
      existing.lastSeenAt = nowIso();
      applyOfficial2027RetentionsForMember(record, existing);

      if (targetFranchise && targetFranchise !== prevFranchise) {
        pushEvent(record, {
          eventType: "franchise_selected",
          actorMemberId: existing.id,
          franchiseCode: targetFranchise,
          playerId: null,
          amountLakhs: null,
          summary: `${existing.displayName} selected ${targetFranchise}`,
        });
        pushSystemChat(
          record,
          `${targetFranchise} has been claimed by ${existing.displayName}.`,
          targetFranchise
        );
      }

      updateRoomReadyState(record);
      await saveRoomRecord(record);
      return {
        snapshot: toPublicSnapshot(record),
        participantToken: token,
        memberId: existing.id,
      };
    }

    const newMember: StoredMember = {
      id: uid(),
      participantToken: token,
      displayName: cleanName,
      role: targetRole,
      franchiseCode: targetFranchise,
      isHost: false,
      isKicked: false,
      isConnected: true,
      purseRemainingLakhs: record.settings.startingPurseLakhs,
      tradeCardsUsed: 0,
      joinedAt: nowIso(),
      lastSeenAt: nowIso(),
    };

    record.members.push(newMember);
    applyOfficial2027RetentionsForMember(record, newMember);
    pushEvent(record, {
      eventType: "member_joined",
      actorMemberId: newMember.id,
      franchiseCode: targetFranchise,
      playerId: null,
      amountLakhs: null,
      summary: `${cleanName} joined as ${targetRole === "player" ? targetFranchise : "Spectator"}`,
    });

    if (targetFranchise) {
      pushSystemChat(
        record,
        `${cleanName} joined and claimed ${targetFranchise}!`,
        targetFranchise
      );
    } else {
      pushSystemChat(record, `${cleanName} joined the room as a Spectator.`);
    }

    updateRoomReadyState(record);
    await saveRoomRecord(record);

    return {
      snapshot: toPublicSnapshot(record),
      participantToken: token,
      memberId: newMember.id,
    };
  });
}

export async function placeBid(input: {
  code: string;
  participantToken: string;
  expectedLotIndex?: number;
}): Promise<{ snapshot: PublicRoomSnapshot; amountLakhs: number }> {
  return withRoomLock(input.code, async () => {
    let record = await getRoomRecord(input.code);
    if (!record) throw new Error("Room not found");

    const MAX_CAS_ATTEMPTS = 8;
    for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt++) {
      const settled = settleLotIfExpired(record);
      const tradeExpired = expireTradesIfNeeded(record);
      if (settled) {
        await saveRoomRecord(record, tradeExpired ? "full" : "lot");
        throw new Error("Bidding timer just expired for this player.");
      }

      if (record.room.status !== "in_progress") {
        throw new Error("Auction is not currently active.");
      }
      if (record.auction.lotStatus !== "bidding" || !record.auction.currentPlayerId) {
        throw new Error("No player is currently open for bidding.");
      }
      if (
        input.expectedLotIndex !== undefined &&
        record.auction.currentLotIndex !== input.expectedLotIndex
      ) {
        throw new Error("Lot already advanced to another player.");
      }

      const member = record.members.find(
        (m) => m.participantToken === input.participantToken && !m.isKicked
      );
      if (!member || member.role !== "player" || !member.franchiseCode) {
        throw new Error("Only franchise owners can place bids.");
      }

      if (record.auction.highestBidderMemberId === member.id) {
        throw new Error("You already hold the highest bid.");
      }

      const lot = record.lots[record.auction.currentLotIndex];
      if (!lot || lot.status !== "active") {
        throw new Error("Active lot is no longer open.");
      }

      const playerMap = buildPlayersMap(record);
      const player = playerMap.get(lot.playerId);
      if (!player) throw new Error("Player data missing.");

      const memberSquad = record.squads.filter((s) => s.memberId === member.id);
      if (memberSquad.length >= record.settings.maxSquadSize) {
        throw new Error(
          `Squad Full (${memberSquad.length}/${record.settings.maxSquadSize}) — bidding is blocked.`
        );
      }

      if (player.isOverseas) {
        const overseasCount = memberSquad.filter(
          (s) => playerMap.get(s.playerId)?.isOverseas
        ).length;
        if (overseasCount >= record.settings.maxOverseas) {
          throw new Error(
            `Overseas player limit reached (${overseasCount}/${record.settings.maxOverseas}) — bidding is blocked.`
          );
        }
      }

      const nextBid = computeNextValidBidLakhs(
        record.auction.currentBidLakhs,
        lot.basePriceLakhs,
        Boolean(record.auction.highestBidderMemberId),
        record.settings.bidIncrementMode
      );

      const reservedTradeCash = getMemberOpenTradeReservedCashLakhs(record, member.id);
      const availablePurse = member.purseRemainingLakhs - reservedTradeCash;
      if (availablePurse < nextBid) {
        throw new Error(
          reservedTradeCash > 0
            ? `Insufficient free purse (${formatCurrencyLakhs(availablePurse)} available; ${formatCurrencyLakhs(reservedTradeCash)} locked in pinned trade).`
            : `Insufficient purse (${formatCurrencyLakhs(member.purseRemainingLakhs)} left).`
        );
      }

      const expectedVersion = record.auction.version;
      const timerSec = lot.customTimerSec ?? record.auction.timerDurationSec;
      const newEndsAt = new Date(Date.now() + timerSec * 1000).toISOString();

      const candidate: StoredRoomRecord = {
        ...record,
        room: { ...record.room },
        auction: {
          ...record.auction,
          currentBidLakhs: nextBid,
          highestBidderMemberId: member.id,
          highestBidderFranchise: member.franchiseCode,
          timerEndsAt: newEndsAt,
          passedMemberIds: record.auction.passedMemberIds.filter(
            (id) => id !== member.id
          ),
          version: expectedVersion + 1,
          lastTransitionNote: `${member.franchiseCode} bid ${formatCurrencyLakhs(nextBid)}`,
        },
        bids: [...record.bids],
        events: [...record.events],
        chatMessages: [...record.chatMessages],
      };

      candidate.bids.unshift({
        id: uid(),
        playerId: player.id,
        memberId: member.id,
        franchiseCode: member.franchiseCode,
        amountLakhs: nextBid,
        createdAt: nowIso(),
      });
      if (candidate.bids.length > 300) candidate.bids.length = 300;

      pushEvent(candidate, {
        eventType: "bid",
        actorMemberId: member.id,
        franchiseCode: member.franchiseCode,
        playerId: player.id,
        amountLakhs: nextBid,
        summary: `${member.franchiseCode} placed a bid of ${formatCurrencyLakhs(nextBid)} for ${player.name}`,
      });
      pushSystemChat(
        candidate,
        `${member.franchiseCode} placed a bid of ${formatCurrencyLakhs(nextBid)}!`,
        member.franchiseCode
      );

      const casResult = await saveBidRecordCAS(
        candidate,
        expectedVersion,
        tradeExpired ? "full" : "bid"
      );

      if (casResult === "committed") {
        scheduleAutoSettleIfActive(candidate);
        return {
          snapshot: toPublicSnapshot(candidate),
          amountLakhs: nextBid,
        };
      }

      // Multi-lambda CAS conflict: wait briefly with jitter, refresh auction state, and escalate cleanly
      await new Promise((r) => setTimeout(r, 12 + Math.floor(Math.random() * 25)));
      const refreshed = await refreshFastRoomState(record);
      if (!refreshed) throw new Error("Room not found");
      record = refreshed;
    }

    throw new Error("High bid traffic — please click Bid again.");
  });
}

export async function passCurrentLot(input: {
  code: string;
  participantToken: string;
}): Promise<PublicRoomSnapshot> {
  return withRoomLock(input.code, async () => {
    const record = await getRoomRecord(input.code);
    if (!record) throw new Error("Room not found");

    const settled = settleLotIfExpired(record);
    if (settled) {
      await saveRoomRecord(record, "lot");
      return toPublicSnapshot(record);
    }

    if (record.room.status !== "in_progress" || record.auction.lotStatus !== "bidding") {
      throw new Error("No active bidding round to pass.");
    }

    const member = record.members.find(
      (m) => m.participantToken === input.participantToken && !m.isKicked
    );
    if (!member || member.role !== "player") {
      throw new Error("Only franchise owners can pass.");
    }
    if (record.auction.highestBidderMemberId === member.id) {
      throw new Error("Highest bidder cannot pass their own bid.");
    }

    if (!record.auction.passedMemberIds.includes(member.id)) {
      record.auction.passedMemberIds.push(member.id);
      record.auction.version += 1;
      pushEvent(record, {
        eventType: "pass",
        actorMemberId: member.id,
        franchiseCode: member.franchiseCode,
        playerId: record.auction.currentPlayerId,
        amountLakhs: null,
        summary: `${member.franchiseCode} passed on this lot`,
      });
    }

    // Check if all active eligible owners (excluding current highest bidder) have passed
    const playerMap = buildPlayersMap(record);
    const currentLot = record.lots[record.auction.currentLotIndex];
    const currentPlayer = record.auction.currentPlayerId
      ? playerMap.get(record.auction.currentPlayerId)
      : null;
    const nextBidForCheck = currentLot
      ? computeNextValidBidLakhs(
          record.auction.currentBidLakhs,
          currentLot.basePriceLakhs,
          Boolean(record.auction.highestBidderMemberId),
          record.settings.bidIncrementMode
        )
      : 0;

    const otherActiveOwners = record.members.filter((m) => {
      if (m.isKicked || m.role !== "player" || !m.franchiseCode) return false;
      if (m.id === record.auction.highestBidderMemberId) return false;
      // Exclude owners capped out by squad limit, overseas limit, or remaining purse
      const squad = record.squads.filter((s) => s.memberId === m.id);
      if (squad.length >= record.settings.maxSquadSize) return false;
      if (currentPlayer?.isOverseas) {
        const os = squad.filter((s) => playerMap.get(s.playerId)?.isOverseas).length;
        if (os >= record.settings.maxOverseas) return false;
      }
      if (m.purseRemainingLakhs < nextBidForCheck) return false;
      return true;
    });

    const everyoneOtherPassed = otherActiveOwners.every((o) =>
      record.auction.passedMemberIds.includes(o.id)
    );

    if (everyoneOtherPassed && otherActiveOwners.length >= 0) {
      // Only auto-settle when at least 1 other owner exists and passed
      const totalOwners = record.members.filter(
        (m) => !m.isKicked && m.role === "player" && m.franchiseCode
      ).length;
      if (totalOwners >= 2 || record.auction.highestBidderMemberId === null) {
        finalizeCurrentLot(record, "all_passed");
      }
    }

    await saveRoomRecord(record, "lot");
    return toPublicSnapshot(record);
  });
}

export type HostActionPayload =
  | { action: "start_auction" }
  | { action: "pause_auction" }
  | { action: "resume_auction" }
  | { action: "end_auction" }
  | { action: "next_player" }
  | { action: "skip_player" }
  | { action: "jump_to_set"; setNo: number }
  | { action: "re_auction_unsold"; playerId?: string }
  | { action: "correct_mistake"; mode: "undo_last_bid" | "revert_last_sale" }
  | { action: "set_timer"; timerDurationSec: number; lotPlayerId?: string }
  | { action: "set_increment"; bidIncrementMode: BidIncrementMode }
  | { action: "set_theme"; themeId: RoomThemeId }
  | { action: "set_roast_level"; roastLevel: RoastLevel }
  | { action: "set_trade_cards"; tradeCardsPerTeam: number }
  | { action: "toggle_entry_lock"; locked: boolean }
  | { action: "close_room" }
  | { action: "kick_member"; memberId: string }
  | { action: "delete_chat"; messageId: string }
  | { action: "import_csv"; csvText: string };

export async function executeHostAction(
  code: string,
  participantToken: string,
  payload: HostActionPayload
): Promise<PublicRoomSnapshot> {
  return withRoomLock(code, async () => {
    const record = await getRoomRecord(code);
    if (!record) throw new Error("Room not found");

    const actor = record.members.find(
      (m) => m.participantToken === participantToken && !m.isKicked
    );
    if (!actor || (!actor.isHost && record.room.hostToken !== participantToken)) {
      throw new Error("Only the room host can perform this action.");
    }

    // Settle any expired lot or 3-minute trade timers before evaluating host control
    settleLotIfExpired(record);
    expireTradesIfNeeded(record);

    switch (payload.action) {
      case "start_auction": {
        const activeOwners = record.members.filter(
          (m) => !m.isKicked && m.role === "player" && m.franchiseCode
        );
        if (activeOwners.length === 0) {
          throw new Error("At least 1 franchise owner must join before starting.");
        }
        const firstPendingIdx = pickNextRandomLotIndexInCurrentSet(record);
        if (firstPendingIdx === -1) {
          throw new Error("No players available in the auction pool.");
        }
        record.room.status = "in_progress";
        pushEvent(record, {
          eventType: "auction_started",
          actorMemberId: actor.id,
          franchiseCode: actor.franchiseCode,
          playerId: null,
          amountLakhs: null,
          summary: `Auction started by ${actor.displayName}`,
        });
        pushSystemChat(record, "THE AUCTION IS LIVE! Let the bidding begin!");
        activateLotAtIndex(record, firstPendingIdx);
        break;
      }

      case "pause_auction": {
        if (record.room.status !== "in_progress") {
          throw new Error("Auction is not running.");
        }
        clearLotTimeout(record.room.code);
        const remainingMs =
          record.auction.lotStatus === "bidding" && record.auction.timerEndsAt
            ? Math.max(
                1000,
                new Date(record.auction.timerEndsAt).getTime() - Date.now()
              )
            : null;
        record.room.status = "paused";
        record.auction.autoAdvanceAt = null;
        if (record.auction.lotStatus === "bidding") {
          record.auction.lotStatus = "paused";
          record.auction.pausedRemainingMs = remainingMs;
          record.auction.timerEndsAt = null;
        }
        record.auction.version += 1;
        pushEvent(record, {
          eventType: "paused",
          actorMemberId: actor.id,
          franchiseCode: actor.franchiseCode,
          playerId: record.auction.currentPlayerId,
          amountLakhs: null,
          summary: "The auction has been paused by the host.",
        });
        pushSystemChat(record, "The auction has been paused by the host.");
        break;
      }

      case "resume_auction": {
        if (record.room.status !== "paused") {
          throw new Error("Auction is not paused.");
        }
        record.room.status = "in_progress";
        if (record.auction.lotStatus === "paused") {
          const ms =
            record.auction.pausedRemainingMs ??
            record.auction.timerDurationSec * 1000;
          record.auction.lotStatus = "bidding";
          record.auction.timerEndsAt = new Date(Date.now() + ms).toISOString();
          record.auction.pausedRemainingMs = null;
          scheduleAutoSettleIfActive(record);
        } else if (
          record.auction.lotStatus === "sold" ||
          record.auction.lotStatus === "unsold"
        ) {
          advanceToNextRandomLot(record, actor.id);
        }
        record.auction.version += 1;
        pushEvent(record, {
          eventType: "resumed",
          actorMemberId: actor.id,
          franchiseCode: actor.franchiseCode,
          playerId: record.auction.currentPlayerId,
          amountLakhs: null,
          summary: "The auction has resumed.",
        });
        pushSystemChat(record, "The auction has resumed!");
        break;
      }

      case "next_player": {
        if (
          record.room.status !== "in_progress" &&
          record.room.status !== "paused"
        ) {
          throw new Error("Start the auction first.");
        }
        clearLotTimeout(record.room.code);
        if (record.auction.lotStatus === "bidding") {
          finalizeCurrentLot(record, "timer");
        }
        advanceToNextRandomLot(record, actor.id);
        break;
      }

      case "skip_player": {
        const currentLot = record.lots[record.auction.currentLotIndex];
        if (!currentLot) throw new Error("No current player lot.");
        clearLotTimeout(record.room.code);

        if (currentLot.status === "active" || currentLot.status === "pending") {
          currentLot.status = "skipped";
          const playerMap = buildPlayersMap(record);
          const pName = playerMap.get(currentLot.playerId)?.name ?? currentLot.playerId;
          pushEvent(record, {
            eventType: "skipped",
            actorMemberId: actor.id,
            franchiseCode: null,
            playerId: currentLot.playerId,
            amountLakhs: null,
            summary: `${pName} was skipped by the host`,
          });
          pushSystemChat(record, `Host skipped ${pName}.`);
        }

        advanceToNextRandomLot(record, actor.id);
        break;
      }

      case "re_auction_unsold": {
        const targets = record.lots.filter(
          (l) =>
            (l.status === "unsold" || l.status === "skipped") &&
            (!payload.playerId || l.playerId === payload.playerId)
        );
        if (targets.length === 0) {
          throw new Error("No unsold or skipped players found to re-auction.");
        }
        for (const lot of targets) {
          lot.status = "pending";
          lot.roundNumber += 1;
          lot.soldToMemberId = null;
          lot.soldToFranchise = null;
          lot.soldPriceLakhs = null;
          lot.setNo = 99;
          lot.setCode = "ACC";
          lot.setLabel = "Set 99 • Accelerated Re-Auction";
        }
        record.auction.version += 1;
        pushEvent(record, {
          eventType: "re_auction",
          actorMemberId: actor.id,
          franchiseCode: null,
          playerId: payload.playerId ?? null,
          amountLakhs: null,
          summary: `Host queued ${targets.length} unsold player(s) for re-auction`,
        });
        pushSystemChat(
          record,
          `Accelerated Round: ${targets.length} unsold player(s) brought back to the auction pool!`
        );

        if (
          record.room.status === "completed" ||
          record.auction.lotStatus === "completed" ||
          record.auction.lotStatus === "sold" ||
          record.auction.lotStatus === "unsold"
        ) {
          advanceToNextRandomLot(record, actor.id);
        }
        break;
      }

      case "correct_mistake": {
        const playerMap = buildPlayersMap(record);
        if (payload.mode === "undo_last_bid") {
          const lot = record.lots[record.auction.currentLotIndex];
          if (!lot || record.auction.lotStatus !== "bidding") {
            throw new Error("Undo bid is only available while bidding is active.");
          }
          const lotBids = record.bids.filter((b) => b.playerId === lot.playerId);
          const lastBid = lotBids[0];
          if (!lastBid) {
            throw new Error("No bids to undo on the current lot.");
          }
          // Remove the most recent bid
          const idxInAll = record.bids.findIndex((b) => b.id === lastBid.id);
          if (idxInAll !== -1) record.bids.splice(idxInAll, 1);

          const prevBid = lotBids[1];
          if (prevBid) {
            record.auction.currentBidLakhs = prevBid.amountLakhs;
            record.auction.highestBidderMemberId = prevBid.memberId;
            record.auction.highestBidderFranchise = prevBid.franchiseCode;
          } else {
            record.auction.currentBidLakhs = 0;
            record.auction.highestBidderMemberId = null;
            record.auction.highestBidderFranchise = null;
          }

          const timerSec = lot.customTimerSec ?? record.auction.timerDurationSec;
          record.auction.timerEndsAt = new Date(
            Date.now() + timerSec * 1000
          ).toISOString();
          record.auction.version += 1;
          scheduleAutoSettleIfActive(record);

          pushEvent(record, {
            eventType: "corrected",
            actorMemberId: actor.id,
            franchiseCode: lastBid.franchiseCode,
            playerId: lot.playerId,
            amountLakhs: lastBid.amountLakhs,
            summary: `Host undid ${lastBid.franchiseCode}'s bid of ${formatCurrencyLakhs(lastBid.amountLakhs)}`,
          });
          pushSystemChat(
            record,
            `Host correction: Undid ${lastBid.franchiseCode}'s last bid of ${formatCurrencyLakhs(lastBid.amountLakhs)}.`
          );
        } else {
          // revert_last_sale
          const soldLots = record.lots.filter((l) => l.status === "sold");
          const currentLot = record.lots[record.auction.currentLotIndex];
          const targetLot =
            currentLot?.status === "sold"
              ? currentLot
              : soldLots[soldLots.length - 1];

          if (!targetLot || !targetLot.soldToMemberId || !targetLot.soldPriceLakhs) {
            throw new Error("No recent player sale to revert.");
          }

          const buyer = record.members.find((m) => m.id === targetLot.soldToMemberId);
          if (buyer) {
            buyer.purseRemainingLakhs += targetLot.soldPriceLakhs;
          }
          record.squads = record.squads.filter(
            (s) => s.playerId !== targetLot.playerId
          );

          const pName = playerMap.get(targetLot.playerId)?.name ?? targetLot.playerId;
          const prevFranchise = targetLot.soldToFranchise;
          const refunded = targetLot.soldPriceLakhs;

          targetLot.status = "pending";
          targetLot.soldToMemberId = null;
          targetLot.soldToFranchise = null;
          targetLot.soldPriceLakhs = null;

          // Clear previous bids for this player so re-bidding starts clean
          record.bids = record.bids.filter((b) => b.playerId !== targetLot.playerId);

          const idx = record.lots.findIndex((l) => l.id === targetLot.id);
          record.room.status = "in_progress";
          activateLotAtIndex(record, idx);

          pushEvent(record, {
            eventType: "corrected",
            actorMemberId: actor.id,
            franchiseCode: prevFranchise,
            playerId: targetLot.playerId,
            amountLakhs: refunded,
            summary: `Host reverted ${pName}'s sale to ${prevFranchise} (${formatCurrencyLakhs(refunded)} refunded)`,
          });
          pushSystemChat(
            record,
            `Host correction: Reverted sale of ${pName} (${formatCurrencyLakhs(refunded)} refunded to ${prevFranchise}). Player is back on the block!`
          );
        }
        break;
      }

      case "jump_to_set": {
        const matchingIndices = record.lots
          .map((l, idx) => ({ l, idx }))
          .filter(({ l }) => l.setNo === payload.setNo && l.status === "pending");
        if (matchingIndices.length === 0) {
          throw new Error(`No pending players remaining in Set ${payload.setNo}.`);
        }
        const targetIdx =
          matchingIndices[Math.floor(Math.random() * matchingIndices.length)].idx;
        clearLotTimeout(record.room.code);
        const curLot = record.lots[record.auction.currentLotIndex];
        if (curLot && curLot.status === "active") {
          if (record.auction.highestBidderMemberId) {
            finalizeCurrentLot(record, "timer");
          } else {
            curLot.status = "pending";
          }
        }
        record.room.status = "in_progress";
        activateLotAtIndex(record, targetIdx);
        pushSystemChat(
          record,
          `Host jumped to ${record.lots[targetIdx].setLabel ?? `Set ${payload.setNo}`}.`
        );
        break;
      }

      case "end_auction": {
        clearLotTimeout(record.room.code);
        if (record.auction.lotStatus === "bidding" && record.auction.highestBidderMemberId) {
          finalizeCurrentLot(record, "timer");
        }
        record.room.status = "completed";
        record.auction.lotStatus = "completed";
        record.auction.timerEndsAt = null;
        record.auction.pausedRemainingMs = null;
        record.auction.version += 1;
        pushEvent(record, {
          eventType: "auction_completed",
          actorMemberId: actor.id,
          franchiseCode: null,
          playerId: null,
          amountLakhs: null,
          summary: `Auction ended by host ${actor.displayName}`,
        });
        pushSystemChat(
          record,
          "Auction ended by host! Team owners can now select their Playing XI and Impact Player."
        );
        break;
      }

      case "set_timer": {
        const sec = Math.max(5, Math.min(120, Math.round(payload.timerDurationSec)));
        if (payload.lotPlayerId) {
          const targetLot = record.lots.find((l) => l.playerId === payload.lotPlayerId);
          if (!targetLot) throw new Error("Lot not found.");
          targetLot.customTimerSec = sec;
          if (
            record.auction.currentPlayerId === payload.lotPlayerId &&
            record.auction.lotStatus === "bidding"
          ) {
            record.auction.timerDurationSec = sec;
            record.auction.timerEndsAt = new Date(Date.now() + sec * 1000).toISOString();
            scheduleAutoSettleIfActive(record);
          }
          pushSystemChat(record, `Host set custom timer to ${sec}s for current/selected player.`);
        } else {
          if (
            record.room.status !== "waiting" &&
            record.room.status !== "ready" &&
            record.room.status !== "paused"
          ) {
            throw new Error("Global timer can be changed before starting or while paused.");
          }
          record.settings.timerDurationSec = sec;
          record.auction.timerDurationSec = sec;
          pushSystemChat(record, `Host updated default auction timer to ${sec} seconds.`);
        }
        record.auction.version += 1;
        break;
      }

      case "set_increment": {
        record.settings.bidIncrementMode = payload.bidIncrementMode;
        record.auction.version += 1;
        pushSystemChat(record, `Host updated bid increment mode to ${payload.bidIncrementMode}.`);
        break;
      }

      case "set_theme": {
        record.room.themeId = payload.themeId;
        record.auction.version += 1;
        pushEvent(record, {
          eventType: "theme_changed",
          actorMemberId: actor.id,
          franchiseCode: null,
          playerId: null,
          amountLakhs: null,
          summary: `Room theme changed to ${payload.themeId}`,
        });
        break;
      }

      case "set_roast_level": {
        record.settings.roastLevel = payload.roastLevel;
        record.auction.version += 1;
        break;
      }

      case "set_trade_cards": {
        const nextCards = Math.max(
          0,
          Math.min(10, Math.round(payload.tradeCardsPerTeam))
        );
        record.settings.tradeCardsPerTeam = nextCards;
        record.auction.version += 1;
        pushEvent(record, {
          eventType: "trade_cards_updated",
          actorMemberId: actor.id,
          franchiseCode: actor.franchiseCode,
          playerId: null,
          amountLakhs: nextCards,
          summary: `Host updated Trade Cards per franchise to ${nextCards}`,
        });
        pushSystemChat(
          record,
          `Host dynamically set Trade Cards to ${nextCards} per franchise.`
        );
        break;
      }

      case "toggle_entry_lock": {
        record.room.isEntryLocked = payload.locked;
        pushSystemChat(
          record,
          payload.locked
            ? "Host locked room entry — no new participants can join."
            : "Host reopened room entry."
        );
        break;
      }

      case "close_room": {
        clearLotTimeout(record.room.code);
        record.room.status = "closed";
        record.room.isEntryLocked = true;
        pushSystemChat(record, "Room has been closed by the host.");
        break;
      }

      case "kick_member": {
        const target = record.members.find((m) => m.id === payload.memberId);
        if (!target) throw new Error("Participant not found.");
        if (target.isHost) throw new Error("Cannot remove the host.");
        target.isKicked = true;
        target.isConnected = false;
        for (const t of record.trades ?? []) {
          if (t.status === "open" && t.proposerMemberId === target.id) {
            t.status = "cancelled";
            t.resolvedAt = nowIso();
          }
        }
        const freedFranchise = target.franchiseCode;
        // Only free franchise if they haven't bought players yet
        if (!record.squads.some((s) => s.memberId === target.id)) {
          target.franchiseCode = null;
          target.role = "spectator";
        }
        pushEvent(record, {
          eventType: "member_removed",
          actorMemberId: actor.id,
          franchiseCode: freedFranchise,
          playerId: null,
          amountLakhs: null,
          summary: `${target.displayName} was removed by the host`,
        });
        pushSystemChat(record, `${target.displayName} was removed from the room by the host.`);
        updateRoomReadyState(record);
        break;
      }

      case "delete_chat": {
        record.chatMessages = record.chatMessages.filter(
          (c) => c.id !== payload.messageId
        );
        break;
      }

      case "import_csv": {
        const imported = parsePlayersCsv(payload.csvText, record.settings.seasonPool);
        const existingIds = new Set(record.lots.map((l) => l.playerId));
        let nextOrder = record.lots.length;
        let addedCount = 0;

        for (const player of imported) {
          if (!existingIds.has(player.id)) {
            const pSet = getPriceTierSet(player.basePriceLakhs);
            const enrichedPlayer: Player = {
              ...player,
              setNo: pSet.setNo,
              setCode: pSet.setCode,
              setLabel: pSet.setLabel,
            };
            record.customPlayers.push(enrichedPlayer);
            record.lots.push({
              id: uid(),
              playerId: enrichedPlayer.id,
              lotOrder: nextOrder++,
              basePriceLakhs: enrichedPlayer.basePriceLakhs,
              customTimerSec: null,
              status: "pending",
              soldToMemberId: null,
              soldToFranchise: null,
              soldPriceLakhs: null,
              roundNumber: 1,
              setNo: pSet.setNo,
              setCode: pSet.setCode,
              setLabel: pSet.setLabel,
            });
            addedCount++;
          }
        }
        pushSystemChat(record, `Host imported ${addedCount} custom player(s) via CSV.`);
        break;
      }
    }

    const fastLotActions = new Set<HostActionPayload["action"]>([
      "start_auction",
      "pause_auction",
      "resume_auction",
      "next_player",
      "skip_player",
      "end_auction",
    ]);
    await saveRoomRecord(
      record,
      fastLotActions.has(payload.action) ? "lot" : "full"
    );
    return toPublicSnapshot(record);
  });
}

export async function sendChatMessage(input: {
  code: string;
  participantToken: string;
  messageType: "text" | "gif" | "reaction";
  content: string;
  gifUrl?: string | null;
}): Promise<PublicRoomSnapshot> {
  return withRoomLock(input.code, async () => {
    const record = await getRoomRecord(input.code);
    if (!record) throw new Error("Room not found");

    const member = record.members.find(
      (m) => m.participantToken === input.participantToken && !m.isKicked
    );
    if (!member) throw new Error("Join the room first to send messages.");

    const clean = input.content.trim();
    if (input.messageType !== "gif" && (!clean || clean.length > 400)) {
      throw new Error("Message must be between 1 and 400 characters.");
    }
    if (input.messageType === "gif" && !input.gifUrl) {
      throw new Error("GIF URL is required.");
    }

    // Simple sliding-window rate limit: max 6 messages per 10 seconds
    const nowMs = Date.now();
    const recent = (record.chatTimestamps[member.participantToken] ?? []).filter(
      (t) => nowMs - t < 10_000
    );
    if (recent.length >= 6) {
      throw new Error("Slow down! Rate limit reached (max 6 messages per 10s).");
    }
    recent.push(nowMs);
    record.chatTimestamps[member.participantToken] = recent;

    record.chatMessages.push({
      id: uid(),
      memberId: member.id,
      senderName: member.displayName,
      senderRole: member.role,
      franchiseCode: member.franchiseCode,
      messageType: input.messageType,
      content: clean || "Sent a GIF",
      gifUrl: input.gifUrl ?? null,
      createdAt: nowIso(),
    });

    if (record.chatMessages.length > 400) {
      record.chatMessages.shift();
    }

    await saveRoomRecord(record, "chat");
    return toPublicSnapshot(record);
  });
}

export async function submitPlayingXI(input: {
  code: string;
  participantToken: string;
  playerIds: string[];
  captainId: string;
  viceCaptainId: string;
  impactPlayerId: string;
}): Promise<PublicRoomSnapshot> {
  const stepResult = await withRoomLock(input.code, async () => {
    const record = await getRoomRecord(input.code);
    if (!record) throw new Error("Room not found");

    const member = record.members.find(
      (m) => m.participantToken === input.participantToken && !m.isKicked
    );
    if (!member || member.role !== "player" || !member.franchiseCode) {
      throw new Error("Only franchise owners can submit a Playing XI.");
    }

    const ownedIds = new Set(
      record.squads.filter((s) => s.memberId === member.id).map((s) => s.playerId)
    );

    const uniqueXI = Array.from(new Set(input.playerIds));
    if (uniqueXI.length !== 11) {
      throw new Error("Playing XI must contain exactly 11 unique players.");
    }
    for (const pid of uniqueXI) {
      if (!ownedIds.has(pid)) {
        throw new Error("Every Playing XI player must belong to your purchased squad.");
      }
    }

    if (!uniqueXI.includes(input.captainId) || !uniqueXI.includes(input.viceCaptainId)) {
      throw new Error("Captain and Vice-Captain must be inside your Playing XI.");
    }
    if (input.captainId === input.viceCaptainId) {
      throw new Error("Captain and Vice-Captain must be different players.");
    }

    if (!ownedIds.has(input.impactPlayerId)) {
      throw new Error("Impact Player must belong to your purchased squad.");
    }
    if (uniqueXI.includes(input.impactPlayerId)) {
      throw new Error("Impact Player cannot already be in the Playing XI.");
    }

    const playerMap = buildPlayersMap(record);
    const maxOverseasXI = Math.min(4, record.settings.maxOverseas);
    const overseasInXI = uniqueXI.filter(
      (pid) => playerMap.get(pid)?.isOverseas
    ).length;
    if (overseasInXI > maxOverseasXI) {
      throw new Error(
        `Playing XI can have at most ${maxOverseasXI} overseas players (currently ${overseasInXI}).`
      );
    }

    const submission: PlayingXISubmission = {
      memberId: member.id,
      franchiseCode: member.franchiseCode,
      playerIds: uniqueXI,
      captainId: input.captainId,
      viceCaptainId: input.viceCaptainId,
      impactPlayerId: input.impactPlayerId,
      submittedAt: nowIso(),
    };

    const existingIdx = record.submissions.findIndex((s) => s.memberId === member.id);
    if (existingIdx !== -1) {
      record.submissions[existingIdx] = submission;
    } else {
      record.submissions.push(submission);
    }

    pushEvent(record, {
      eventType: "xi_submitted",
      actorMemberId: member.id,
      franchiseCode: member.franchiseCode,
      playerId: null,
      amountLakhs: null,
      summary: `${member.franchiseCode} locked in their Playing XI & Impact Player`,
    });
    pushSystemChat(
      record,
      `${member.franchiseCode} locked their Playing XI + Impact Player!`,
      member.franchiseCode
    );

    // Check if ALL active franchise owners (with >= 12 players) have submitted
    const activeOwners = record.members.filter(
      (m) => !m.isKicked && m.role === "player" && m.franchiseCode
    );
    const eligibleOwners = activeOwners.filter(
      (o) => record.squads.filter((s) => s.memberId === o.id).length >= 12
    );
    const submittedIds = new Set(record.submissions.map((s) => s.memberId));
    const allSubmitted =
      eligibleOwners.length > 0 &&
      eligibleOwners.every((o) => submittedIds.has(o.id));

    await saveRoomRecord(record, "full");

    return {
      snapshot: toPublicSnapshot(record),
      shouldAutoEvaluate: allSubmitted,
      roastLevel: record.settings.roastLevel,
      deterministic: allSubmitted
        ? evaluateTeamsDeterministic({
            members: record.members,
            squads: record.squads,
            submissions: record.submissions,
            playersById: playerMap,
            settings: record.settings,
          })
        : null,
    };
  });

  if (!stepResult.shouldAutoEvaluate || !stepResult.deterministic) {
    return stepResult.snapshot;
  }

  // Generate AI commentary outside lock, then persist evaluations & broadcast
  const fullEvaluations = await generateAICommentary(
    stepResult.deterministic,
    stepResult.roastLevel
  );

  return withRoomLock(input.code, async () => {
    const record = await getRoomRecord(input.code);
    if (!record) throw new Error("Room not found");

    record.evaluations = fullEvaluations;
    record.room.status = "completed";
    pushEvent(record, {
      eventType: "evaluations_generated",
      actorMemberId: null,
      franchiseCode: null,
      playerId: null,
      amountLakhs: null,
      summary: `All teams locked Playing XI! AI Rankings auto-revealed (${stepResult.roastLevel} mode)`,
    });
    pushSystemChat(
      record,
      "ALL TEAMS SUBMITTED! AI Cricket Analyst Rankings & Savage Roasts are now LIVE!"
    );

    await saveRoomRecord(record, "full");
    return toPublicSnapshot(record);
  });
}

export async function generateRoomEvaluations(input: {
  code: string;
  participantToken: string;
  roastLevel?: RoastLevel;
}): Promise<PublicRoomSnapshot> {
  const preRecord = await getRoomRecord(input.code);
  if (!preRecord) throw new Error("Room not found");

  const actor = preRecord.members.find(
    (m) => m.participantToken === input.participantToken && !m.isKicked
  );
  if (!actor || (!actor.isHost && preRecord.room.hostToken !== input.participantToken)) {
    throw new Error("Only the host can trigger the final AI Cricket Analyst ranking.");
  }

  const roastLevel = input.roastLevel ?? preRecord.settings.roastLevel;
  const playersById = buildPlayersMap(preRecord);

  const deterministic = evaluateTeamsDeterministic({
    members: preRecord.members,
    squads: preRecord.squads,
    submissions: preRecord.submissions,
    playersById,
    settings: preRecord.settings,
  });

  const fullEvaluations = await generateAICommentary(deterministic, roastLevel);

  return withRoomLock(input.code, async () => {
    const record = await getRoomRecord(input.code);
    if (!record) throw new Error("Room not found");

    record.settings.roastLevel = roastLevel;
    record.evaluations = fullEvaluations;
    record.room.status = "completed";

    pushEvent(record, {
      eventType: "evaluations_generated",
      actorMemberId: actor.id,
      franchiseCode: null,
      playerId: null,
      amountLakhs: null,
      summary: `AI Cricket Analyst generated final rankings (${roastLevel} roast mode)`,
    });
    pushSystemChat(
      record,
      `FINAL VERDICT IS IN! The AI Cricket Analyst has ranked all squads (${roastLevel.replace("_", " ")} mode).`
    );

    await saveRoomRecord(record, "full");
    return toPublicSnapshot(record);
  });
}

export async function proposeTrade(input: {
  code: string;
  participantToken: string;
  targetFranchise?: FranchiseCode | null;
  offerPlayerIds: string[];
  offerCashLakhs: number;
  requestPlayerIds: string[];
  requestCashLakhs: number;
  note?: string | null;
}): Promise<{ snapshot: PublicRoomSnapshot; trade: TradeProposal }> {
  return withRoomLock(input.code, async () => {
    const record = await getRoomRecord(input.code);
    if (!record) throw new Error("Room not found");

    settleLotIfExpired(record);
    expireTradesIfNeeded(record);

    if (record.room.status !== "in_progress" && record.room.status !== "paused") {
      throw new Error("Trades can only be posted while the auction is live or paused.");
    }

    const member = record.members.find(
      (m) => m.participantToken === input.participantToken && !m.isKicked
    );
    if (!member || member.role !== "player" || !member.franchiseCode) {
      throw new Error("Only franchise owners can propose trades.");
    }

    const cardLimit = record.settings.tradeCardsPerTeam ?? 3;
    const cardsUsed = member.tradeCardsUsed ?? 0;
    const cardsLeft = Math.max(0, cardLimit - cardsUsed);
    const activeOpenByMe = (record.trades ?? []).filter(
      (t) => t.status === "open" && t.proposerMemberId === member.id
    ).length;
    if (cardsLeft - activeOpenByMe <= 0) {
      throw new Error(
        cardsLeft <= 0
          ? `No Trade Cards remaining (0/${cardLimit}).`
          : `All ${cardsLeft} remaining Trade Card(s) are already attached to active pinned trades.`
      );
    }

    const offerPlayerIds = Array.from(new Set(input.offerPlayerIds.filter(Boolean)));
    const requestPlayerIds = Array.from(new Set(input.requestPlayerIds.filter(Boolean)));
    const offerCashLakhs = Math.max(0, Math.round(input.offerCashLakhs || 0));
    const requestCashLakhs = Math.max(0, Math.round(input.requestCashLakhs || 0));

    if (offerPlayerIds.length === 0 && offerCashLakhs === 0) {
      throw new Error("Offer at least one player or cash amount.");
    }
    if (requestPlayerIds.length === 0 && requestCashLakhs === 0) {
      throw new Error("Specify requested player(s) or an asking cash amount.");
    }

    let resolvedTargetFranchise: FranchiseCode | null = input.targetFranchise ?? null;
    if (resolvedTargetFranchise && resolvedTargetFranchise === member.franchiseCode) {
      throw new Error("You cannot trade with your own franchise.");
    }

    const playerMap = buildPlayersMap(record);
    const mySquad = record.squads.filter((s) => s.memberId === member.id);
    const mySquadPlayerSet = new Set(mySquad.map((s) => s.playerId));
    const lockedByMe = getMemberLockedTradePlayerIds(record, member.id);

    for (const pid of offerPlayerIds) {
      if (!mySquadPlayerSet.has(pid)) {
        throw new Error(`You do not own ${playerMap.get(pid)?.name ?? pid}.`);
      }
      if (lockedByMe.has(pid)) {
        throw new Error(
          `${playerMap.get(pid)?.name ?? pid} is already locked in another pinned 3-minute trade.`
        );
      }
    }

    // Ensure requested players belong to the target franchise (auto-resolve target if single owner)
    if (requestPlayerIds.length > 0) {
      for (const pid of requestPlayerIds) {
        const ownerSquad = record.squads.find((s) => s.playerId === pid);
        if (!ownerSquad) {
          throw new Error(`Requested player ${playerMap.get(pid)?.name ?? pid} is not owned by any team.`);
        }
        if (ownerSquad.memberId === member.id) {
          throw new Error(`You already own ${playerMap.get(pid)?.name ?? pid}.`);
        }
        if (!resolvedTargetFranchise) {
          resolvedTargetFranchise = ownerSquad.franchiseCode;
        } else if (ownerSquad.franchiseCode !== resolvedTargetFranchise) {
          throw new Error("All requested players must belong to the same target franchise.");
        }
      }
    }

    if (resolvedTargetFranchise) {
      const targetOwner = record.members.find(
        (m) =>
          !m.isKicked &&
          m.role === "player" &&
          m.franchiseCode === resolvedTargetFranchise
      );
      if (!targetOwner) {
        throw new Error(`${resolvedTargetFranchise} does not have an active owner.`);
      }
    }

    // Check cash availability (respecting active live highest bid & open trade reserves)
    const alreadyReserved = getMemberOpenTradeReservedCashLakhs(record, member.id);
    const activeBidHold =
      record.auction.lotStatus === "bidding" &&
      record.auction.highestBidderMemberId === member.id
        ? record.auction.currentBidLakhs
        : 0;
    const freeCash = member.purseRemainingLakhs - alreadyReserved - activeBidHold;
    if (offerCashLakhs > freeCash) {
      throw new Error(
        `Insufficient free purse to escrow ${formatCurrencyLakhs(offerCashLakhs)} (${formatCurrencyLakhs(Math.max(0, freeCash))} available).`
      );
    }

    const cleanNote = input.note ? input.note.trim().slice(0, 120) : null;
    const createdAt = nowIso();
    const expiresAt = new Date(Date.now() + TRADE_WINDOW_MS).toISOString();

    const trade: TradeProposal = {
      id: uid(),
      proposerMemberId: member.id,
      proposerFranchise: member.franchiseCode,
      targetFranchise: resolvedTargetFranchise,
      offerPlayerIds,
      offerCashLakhs,
      requestPlayerIds,
      requestCashLakhs,
      note: cleanNote || null,
      status: "open",
      acceptedByMemberId: null,
      acceptedByFranchise: null,
      createdAt,
      expiresAt,
      resolvedAt: null,
    };

    record.trades = [trade, ...(record.trades ?? [])].slice(0, 100);
    record.auction.version += 1;

    const giveText = describeTradeSide(offerPlayerIds, offerCashLakhs, playerMap);
    const wantText = describeTradeSide(requestPlayerIds, requestCashLakhs, playerMap);
    const targetLabel = resolvedTargetFranchise ?? "ANY TEAM";

    pushEvent(record, {
      eventType: "trade_proposed",
      actorMemberId: member.id,
      franchiseCode: member.franchiseCode,
      playerId: offerPlayerIds[0] ?? requestPlayerIds[0] ?? null,
      amountLakhs: offerCashLakhs || requestCashLakhs || null,
      summary: `${member.franchiseCode} posted 3m trade (${targetLabel}): Gives ${giveText} for ${wantText}`,
    });
    pushSystemChat(
      record,
      `🔄 TRADE OFFER (3:00): ${member.franchiseCode} offers [${giveText}] for [${wantText}] (${resolvedTargetFranchise ? `to ${resolvedTargetFranchise}` : "Open to ANY team"}) — Open Trade Desk in header to respond!`,
      member.franchiseCode
    );

    scheduleNextTradeExpiry(record);
    await saveRoomRecord(record, "full");
    return { snapshot: toPublicSnapshot(record), trade };
  });
}

export async function respondToTrade(input: {
  code: string;
  participantToken: string;
  tradeId: string;
  decision: "accept" | "decline" | "cancel";
}): Promise<PublicRoomSnapshot> {
  return withRoomLock(input.code, async () => {
    const record = await getRoomRecord(input.code);
    if (!record) throw new Error("Room not found");

    settleLotIfExpired(record);
    const anyExpired = expireTradesIfNeeded(record);

    const trade = (record.trades ?? []).find((t) => t.id === input.tradeId);
    if (!trade) throw new Error("Trade offer not found.");

    if (trade.status === "expired") {
      if (anyExpired) await saveRoomRecord(record, "full");
      throw new Error("This 3-minute trade offer expired and returned to the owner.");
    }
    if (trade.status !== "open") {
      throw new Error(`Trade is already ${trade.status}.`);
    }

    const actor = record.members.find(
      (m) => m.participantToken === input.participantToken && !m.isKicked
    );
    if (!actor || actor.role !== "player" || !actor.franchiseCode) {
      throw new Error("Only active franchise owners can respond to trades.");
    }

    const playerMap = buildPlayersMap(record);

    if (input.decision === "cancel") {
      if (trade.proposerMemberId !== actor.id && !actor.isHost) {
        throw new Error("Only the proposer can cancel this trade offer.");
      }
      trade.status = "cancelled";
      trade.resolvedAt = nowIso();
      record.auction.version += 1;
      pushSystemChat(
        record,
        `Trade cancelled: ${trade.proposerFranchise}'s offer (${describeTradeSide(trade.offerPlayerIds, trade.offerCashLakhs, playerMap)}) returned back to squad.`,
        trade.proposerFranchise
      );
      scheduleNextTradeExpiry(record);
      await saveRoomRecord(record, "full");
      return toPublicSnapshot(record);
    }

    if (input.decision === "decline") {
      if (!trade.targetFranchise || actor.franchiseCode !== trade.targetFranchise) {
        throw new Error("Only the target franchise can decline a targeted trade.");
      }
      trade.status = "declined";
      trade.resolvedAt = nowIso();
      record.auction.version += 1;
      pushSystemChat(
        record,
        `${actor.franchiseCode} declined ${trade.proposerFranchise}'s trade offer — players & purse returned.`,
        actor.franchiseCode
      );
      scheduleNextTradeExpiry(record);
      await saveRoomRecord(record, "full");
      return toPublicSnapshot(record);
    }

    // decision === "accept"
    if (record.room.status !== "in_progress" && record.room.status !== "paused") {
      throw new Error("Trades can only be accepted while the auction is live or paused.");
    }
    if (actor.id === trade.proposerMemberId) {
      throw new Error("You cannot accept your own trade offer.");
    }
    if (trade.targetFranchise && actor.franchiseCode !== trade.targetFranchise) {
      throw new Error(`This trade is exclusively offered to ${trade.targetFranchise}.`);
    }

    const proposer = record.members.find(
      (m) => m.id === trade.proposerMemberId && !m.isKicked && m.role === "player" && m.franchiseCode
    );
    if (!proposer || !proposer.franchiseCode) {
      trade.status = "cancelled";
      trade.resolvedAt = nowIso();
      await saveRoomRecord(record, "full");
      throw new Error("Proposing franchise owner is no longer active.");
    }

    const cardLimit = record.settings.tradeCardsPerTeam ?? 3;
    const proposerCardsLeft = Math.max(0, cardLimit - (proposer.tradeCardsUsed ?? 0));
    const accepterCardsLeft = Math.max(0, cardLimit - (actor.tradeCardsUsed ?? 0));
    if (proposerCardsLeft <= 0) {
      throw new Error(`${proposer.franchiseCode} has no Trade Cards left.`);
    }
    if (accepterCardsLeft <= 0) {
      throw new Error(`You have 0 Trade Cards left (0/${cardLimit}).`);
    }

    const proposerSquad = record.squads.filter((s) => s.memberId === proposer.id);
    const accepterSquad = record.squads.filter((s) => s.memberId === actor.id);
    const proposerIds = new Set(proposerSquad.map((s) => s.playerId));
    const accepterIds = new Set(accepterSquad.map((s) => s.playerId));
    const accepterLocked = getMemberLockedTradePlayerIds(record, actor.id, trade.id);

    for (const pid of trade.offerPlayerIds) {
      if (!proposerIds.has(pid)) {
        throw new Error(`${proposer.franchiseCode} no longer owns ${playerMap.get(pid)?.name ?? pid}.`);
      }
    }
    for (const pid of trade.requestPlayerIds) {
      if (!accepterIds.has(pid)) {
        throw new Error(`Your squad does not own ${playerMap.get(pid)?.name ?? pid}.`);
      }
      if (accepterLocked.has(pid)) {
        throw new Error(
          `${playerMap.get(pid)?.name ?? pid} is currently locked in your own pinned trade offer.`
        );
      }
    }

    const offerSet = new Set(trade.offerPlayerIds);
    const requestSet = new Set(trade.requestPlayerIds);

    const proposerNewSquad = [
      ...proposerSquad.filter((s) => !offerSet.has(s.playerId)),
      ...accepterSquad.filter((s) => requestSet.has(s.playerId)),
    ];
    const accepterNewSquad = [
      ...accepterSquad.filter((s) => !requestSet.has(s.playerId)),
      ...proposerSquad.filter((s) => offerSet.has(s.playerId)),
    ];

    const currentLotPlayer = record.auction.currentPlayerId
      ? playerMap.get(record.auction.currentPlayerId)
      : null;

    const proposerActiveBidHold =
      record.auction.lotStatus === "bidding" &&
      record.auction.highestBidderMemberId === proposer.id;
    const accepterActiveBidHold =
      record.auction.lotStatus === "bidding" &&
      record.auction.highestBidderMemberId === actor.id;

    const proposerMaxSlots =
      record.settings.maxSquadSize - (proposerActiveBidHold ? 1 : 0);
    const accepterMaxSlots =
      record.settings.maxSquadSize - (accepterActiveBidHold ? 1 : 0);

    if (proposerNewSquad.length > proposerMaxSlots) {
      throw new Error(
        `${proposer.franchiseCode} would exceed the ${record.settings.maxSquadSize}-player squad limit.`
      );
    }
    if (accepterNewSquad.length > accepterMaxSlots) {
      throw new Error(
        `Accepting this trade would exceed your ${record.settings.maxSquadSize}-player squad limit.`
      );
    }

    const proposerNewOs = proposerNewSquad.filter(
      (s) => playerMap.get(s.playerId)?.isOverseas
    ).length;
    const accepterNewOs = accepterNewSquad.filter(
      (s) => playerMap.get(s.playerId)?.isOverseas
    ).length;

    const proposerOsLimit =
      record.settings.maxOverseas -
      (proposerActiveBidHold && currentLotPlayer?.isOverseas ? 1 : 0);
    const accepterOsLimit =
      record.settings.maxOverseas -
      (accepterActiveBidHold && currentLotPlayer?.isOverseas ? 1 : 0);

    if (proposerNewOs > proposerOsLimit) {
      throw new Error(
        `${proposer.franchiseCode} would exceed the ${record.settings.maxOverseas}-overseas limit.`
      );
    }
    if (accepterNewOs > accepterOsLimit) {
      throw new Error(
        `Accepting this trade would exceed your ${record.settings.maxOverseas}-overseas player limit.`
      );
    }

    const proposerOtherReserve = getMemberOpenTradeReservedCashLakhs(
      record,
      proposer.id,
      trade.id
    );
    const accepterOtherReserve = getMemberOpenTradeReservedCashLakhs(
      record,
      actor.id,
      trade.id
    );
    const proposerBidLakhs = proposerActiveBidHold ? record.auction.currentBidLakhs : 0;
    const accepterBidLakhs = accepterActiveBidHold ? record.auction.currentBidLakhs : 0;

    const proposerNewPurse =
      proposer.purseRemainingLakhs - trade.offerCashLakhs + trade.requestCashLakhs;
    const accepterNewPurse =
      actor.purseRemainingLakhs - trade.requestCashLakhs + trade.offerCashLakhs;

    if (proposerNewPurse - proposerOtherReserve - proposerBidLakhs < 0) {
      throw new Error(`${proposer.franchiseCode} no longer has enough free purse to complete this trade.`);
    }
    if (accepterNewPurse - accepterOtherReserve - accepterBidLakhs < 0) {
      throw new Error(
        `Insufficient free purse (${formatCurrencyLakhs(
          Math.max(0, actor.purseRemainingLakhs - accepterOtherReserve - accepterBidLakhs)
        )} available).`
      );
    }

    // Execute atomic squad + purse + trade card swap
    const pureCashForSingleOffer =
      trade.offerPlayerIds.length === 1 &&
      trade.requestPlayerIds.length === 0 &&
      trade.offerCashLakhs === 0 &&
      trade.requestCashLakhs > 0;
    const pureCashForSingleRequest =
      trade.requestPlayerIds.length === 1 &&
      trade.offerPlayerIds.length === 0 &&
      trade.requestCashLakhs === 0 &&
      trade.offerCashLakhs > 0;

    const acquiredTime = nowIso();
    for (const entry of record.squads) {
      if (entry.memberId === proposer.id && offerSet.has(entry.playerId)) {
        entry.memberId = actor.id;
        entry.franchiseCode = actor.franchiseCode;
        entry.acquiredAt = acquiredTime;
        entry.isRetained = false;
        if (pureCashForSingleOffer) {
          entry.purchasePriceLakhs = trade.requestCashLakhs;
        }
      } else if (entry.memberId === actor.id && requestSet.has(entry.playerId)) {
        entry.memberId = proposer.id;
        entry.franchiseCode = proposer.franchiseCode;
        entry.acquiredAt = acquiredTime;
        entry.isRetained = false;
        if (pureCashForSingleRequest) {
          entry.purchasePriceLakhs = trade.offerCashLakhs;
        }
      }
    }

    proposer.purseRemainingLakhs = proposerNewPurse;
    actor.purseRemainingLakhs = accepterNewPurse;
    proposer.tradeCardsUsed = (proposer.tradeCardsUsed ?? 0) + 1;
    actor.tradeCardsUsed = (actor.tradeCardsUsed ?? 0) + 1;

    trade.status = "accepted";
    trade.acceptedByMemberId = actor.id;
    trade.acceptedByFranchise = actor.franchiseCode;
    trade.resolvedAt = acquiredTime;

    // Cancel any other open trades whose offered players just moved
    const movedPlayers = new Set([...trade.offerPlayerIds, ...trade.requestPlayerIds]);
    for (const other of record.trades ?? []) {
      if (
        other.id !== trade.id &&
        other.status === "open" &&
        other.offerPlayerIds.some((pid) => movedPlayers.has(pid))
      ) {
        other.status = "cancelled";
        other.resolvedAt = acquiredTime;
      }
    }

    // Clear Playing XI submissions for either team if any existed
    record.submissions = record.submissions.filter(
      (s) => s.memberId !== proposer.id && s.memberId !== actor.id
    );

    record.auction.version += 1;

    const giveText = describeTradeSide(trade.offerPlayerIds, trade.offerCashLakhs, playerMap);
    const wantText = describeTradeSide(trade.requestPlayerIds, trade.requestCashLakhs, playerMap);

    pushEvent(record, {
      eventType: "trade_accepted",
      actorMemberId: actor.id,
      franchiseCode: actor.franchiseCode,
      playerId: trade.offerPlayerIds[0] ?? trade.requestPlayerIds[0] ?? null,
      amountLakhs: trade.requestCashLakhs || trade.offerCashLakhs || null,
      summary: `TRADE DONE: ${proposer.franchiseCode} ↔ ${actor.franchiseCode} (${giveText} ⇄ ${wantText})`,
    });
    pushSystemChat(
      record,
      `🤝 TRADE COMPLETED! ${proposer.franchiseCode} gave [${giveText}] ⇄ ${actor.franchiseCode} gave [${wantText}]. (1 Trade Card used each)`,
      actor.franchiseCode
    );

    scheduleNextTradeExpiry(record);
    await saveRoomRecord(record, "full");
    return toPublicSnapshot(record);
  });
}
