import fs from "node:fs";
import path from "node:path";
import { EventEmitter } from "node:events";
import type {
  AuctionEvent,
  AuctionLot,
  AuctionState,
  BidRecord,
  ChatMessage,
  Player,
  PlayingXISubmission,
  PublicRoomSnapshot,
  RoomMember,
  RoomSettings,
  RoomStatus,
  RoomThemeId,
  SquadEntry,
  TeamEvaluation,
  TradeProposal,
} from "@/types/auction";
import { ALL_BUILTIN_PLAYERS } from "@/data/players";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase/server";

export interface StoredMember extends RoomMember {
  participantToken: string;
}

export interface StoredRoomRecord {
  room: {
    id: string;
    code: string;
    name: string;
    hostToken: string;
    status: RoomStatus;
    themeId: RoomThemeId;
    isEntryLocked: boolean;
    createdAt: string;
    updatedAt: string;
  };
  settings: RoomSettings;
  members: StoredMember[];
  auction: AuctionState;
  lots: AuctionLot[];
  bids: BidRecord[];
  events: AuctionEvent[];
  squads: SquadEntry[];
  trades: TradeProposal[];
  submissions: PlayingXISubmission[];
  evaluations: TeamEvaluation[];
  chatMessages: ChatMessage[];
  customPlayers: Player[];
  // Rate limiting metadata per participant token
  chatTimestamps: Record<string, number[]>;
}

export type SyncScope = "full" | "bid" | "lot" | "chat";

interface GlobalStore {
  rooms: Map<string, StoredRoomRecord>;
  locks: Map<string, Promise<unknown>>;
  timers: Map<string, ReturnType<typeof setTimeout>>;
  tradeTimers: Map<string, ReturnType<typeof setTimeout>>;
  syncedRooms: Set<string>;
  emitter: EventEmitter;
  loadedFromDisk: boolean;
}

const g = globalThis as unknown as { __kairosAuctionStore?: GlobalStore };

function getStore(): GlobalStore {
  if (!g.__kairosAuctionStore) {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(200);
    g.__kairosAuctionStore = {
      rooms: new Map(),
      locks: new Map(),
      timers: new Map(),
      tradeTimers: new Map(),
      syncedRooms: new Set(),
      emitter,
      loadedFromDisk: false,
    };
  }
  if (!g.__kairosAuctionStore.loadedFromDisk) {
    g.__kairosAuctionStore.loadedFromDisk = true;
    loadDiskStore(g.__kairosAuctionStore.rooms);
  }
  return g.__kairosAuctionStore;
}

function getDataFilePath(): string {
  return path.join(process.cwd(), ".data", "rooms.json");
}

function loadDiskStore(target: Map<string, StoredRoomRecord>): void {
  try {
    const file = getDataFilePath();
    if (!fs.existsSync(file)) return;
    const raw = fs.readFileSync(file, "utf8");
    const parsed = JSON.parse(raw) as Record<string, StoredRoomRecord>;
    for (const [code, record] of Object.entries(parsed)) {
      if (record?.room?.code) {
        record.trades = record.trades ?? [];
        record.settings.tradeCardsPerTeam =
          record.settings.tradeCardsPerTeam ?? 3;
        record.members = record.members.map((m) => ({
          ...m,
          tradeCardsUsed: m.tradeCardsUsed ?? 0,
        }));
        target.set(code.toUpperCase(), record);
      }
    }
  } catch {
    // Ignore disk load errors in read-only serverless environments
  }
}

function persistToDisk(rooms: Map<string, StoredRoomRecord>): void {
  try {
    const file = getDataFilePath();
    const dir = path.dirname(file);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const obj: Record<string, StoredRoomRecord> = {};
    for (const [k, v] of rooms.entries()) {
      obj[k] = v;
    }
    fs.writeFileSync(file, JSON.stringify(obj), "utf8");
  } catch {
    // Ignore disk write errors on read-only FS
  }
}

export async function withRoomLock<T>(
  code: string,
  fn: () => Promise<T>
): Promise<T> {
  const store = getStore();
  const key = code.toUpperCase();
  const previous = store.locks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = previous.then(() => current);
  store.locks.set(key, chained);

  await previous;
  try {
    return await fn();
  } finally {
    release();
    if (store.locks.get(key) === chained) {
      store.locks.delete(key);
    }
  }
}

export function getRoomRecordSync(code: string): StoredRoomRecord | null {
  const store = getStore();
  return store.rooms.get(code.toUpperCase()) ?? null;
}

export async function getRoomRecord(code: string): Promise<StoredRoomRecord | null> {
  const store = getStore();
  const upper = code.toUpperCase();
  const cached = store.rooms.get(upper);

  if (isSupabaseConfigured()) {
    const admin = getSupabaseAdmin();
    if (cached && admin) {
      // On multi-lambda deployments (e.g. Vercel), check if another instance updated the room
      const { data: meta } = await admin
        .from("rooms")
        .select("updated_at, auctions(version)")
        .eq("code", upper)
        .maybeSingle();

      if (meta) {
        const dbUpdatedMs = new Date(meta.updated_at as string).getTime();
        const cachedMs = new Date(cached.room.updatedAt).getTime();
        const aucArr = meta.auctions as unknown as
          | Array<{ version: number }>
          | { version: number }
          | null;
        const dbVersion = Array.isArray(aucArr)
          ? aucArr[0]?.version
          : aucArr?.version;

        if (
          (dbVersion !== undefined && dbVersion !== cached.auction.version) ||
          dbUpdatedMs > cachedMs
        ) {
          const fresh = await hydrateRoomFromSupabase(upper);
          if (fresh) {
            store.rooms.set(upper, fresh);
            return fresh;
          }
        }
        return cached;
      }
    }

    const hydrated = await hydrateRoomFromSupabase(upper);
    if (hydrated) {
      store.rooms.set(upper, hydrated);
      return hydrated;
    }
  }

  return cached ?? null;
}

export async function saveRoomRecord(
  record: StoredRoomRecord,
  syncScope: SyncScope = "full"
): Promise<void> {
  const store = getStore();
  const upper = record.room.code.toUpperCase();
  record.room.updatedAt = new Date().toISOString();
  store.rooms.set(upper, record);

  // Notify local SSE subscribers immediately for instant zero-lag updates
  const snapshot = toPublicSnapshot(record);
  store.emitter.emit(`room:${upper}`, snapshot);

  persistToDisk(store.rooms);

  if (isSupabaseConfigured()) {
    const effectiveScope = store.syncedRooms.has(upper) ? syncScope : "full";
    await syncRoomToSupabase(record, effectiveScope, store.syncedRooms).catch(
      (err) => {
        console.error("[Supabase sync error]", err);
      }
    );
  }

  // Broadcast via Supabase Realtime if configured (non-blocking for speed)
  const admin = getSupabaseAdmin();
  if (admin) {
    const channel = admin.channel(`room:${upper}`);
    void channel
      .send({
        type: "broadcast",
        event: "room_sync",
        payload: {
          version: record.auction.version,
          updatedAt: record.room.updatedAt,
        },
      })
      .then(() => admin.removeChannel(channel))
      .catch(() => {});
  }
}

export function subscribeRoomUpdates(
  code: string,
  listener: (snapshot: PublicRoomSnapshot) => void
): () => void {
  const store = getStore();
  const event = `room:${code.toUpperCase()}`;
  store.emitter.on(event, listener);
  return () => {
    store.emitter.off(event, listener);
  };
}

export function scheduleLotTimeout(
  code: string,
  delayMs: number,
  callback: () => Promise<void>
): void {
  const store = getStore();
  const upper = code.toUpperCase();
  const existing = store.timers.get(upper);
  if (existing) clearTimeout(existing);

  const safeDelay = Math.max(50, delayMs);
  const handle = setTimeout(() => {
    store.timers.delete(upper);
    callback().catch((err) => console.error("[Lot timeout callback]", err));
  }, safeDelay);
  store.timers.set(upper, handle);
}

export function clearLotTimeout(code: string): void {
  const store = getStore();
  const upper = code.toUpperCase();
  const existing = store.timers.get(upper);
  if (existing) {
    clearTimeout(existing);
    store.timers.delete(upper);
  }
}

export function scheduleTradeTimeout(
  code: string,
  delayMs: number,
  callback: () => Promise<void>
): void {
  const store = getStore();
  const upper = code.toUpperCase();
  const existing = store.tradeTimers.get(upper);
  if (existing) clearTimeout(existing);

  const safeDelay = Math.max(100, delayMs);
  const handle = setTimeout(() => {
    store.tradeTimers.delete(upper);
    callback().catch((err) => console.error("[Trade timeout callback]", err));
  }, safeDelay);
  store.tradeTimers.set(upper, handle);
}

export function clearTradeTimeout(code: string): void {
  const store = getStore();
  const upper = code.toUpperCase();
  const existing = store.tradeTimers.get(upper);
  if (existing) {
    clearTimeout(existing);
    store.tradeTimers.delete(upper);
  }
}

export function toPublicSnapshot(record: StoredRoomRecord): PublicRoomSnapshot {
  // Never expose participantToken or hostToken in public snapshots
  const publicMembers: RoomMember[] = record.members.map((m) => ({
    id: m.id,
    displayName: m.displayName,
    role: m.role,
    franchiseCode: m.franchiseCode,
    isHost: m.isHost,
    isKicked: m.isKicked,
    isConnected: m.isConnected,
    purseRemainingLakhs: m.purseRemainingLakhs,
    tradeCardsUsed: m.tradeCardsUsed ?? 0,
    joinedAt: m.joinedAt,
    lastSeenAt: m.lastSeenAt,
  }));

  // Include all players referenced in this room's lots, squads, and custom imports
  const builtinMap = new Map<string, Player>();
  for (const p of ALL_BUILTIN_PLAYERS) builtinMap.set(p.id, p);

  const playerMap = new Map<string, Player>();
  for (const lot of record.lots) {
    const p = builtinMap.get(lot.playerId);
    if (p) playerMap.set(p.id, p);
  }
  for (const sq of record.squads) {
    const p = builtinMap.get(sq.playerId);
    if (p) playerMap.set(p.id, p);
  }
  for (const p of record.customPlayers) playerMap.set(p.id, p);

  return {
    room: {
      id: record.room.id,
      code: record.room.code,
      name: record.room.name,
      status: record.room.status,
      themeId: record.room.themeId,
      isEntryLocked: record.room.isEntryLocked,
      createdAt: record.room.createdAt,
      updatedAt: record.room.updatedAt,
    },
    settings: record.settings,
    members: publicMembers,
    auction: record.auction,
    lots: record.lots,
    bids: record.bids,
    events: record.events,
    squads: record.squads,
    trades: record.trades ?? [],
    submissions: record.submissions,
    evaluations: record.evaluations,
    chatMessages: record.chatMessages,
    players: Array.from(playerMap.values()),
    serverNow: new Date().toISOString(),
  };
}

async function hydrateRoomFromSupabase(
  code: string
): Promise<StoredRoomRecord | null> {
  const admin = getSupabaseAdmin();
  if (!admin) return null;

  const { data: roomRow } = await admin
    .from("rooms")
    .select("*")
    .eq("code", code)
    .maybeSingle();

  if (!roomRow) return null;

  const [
    { data: settingsRow },
    { data: memberRows },
    { data: auctionRow },
    { data: lotRows },
    { data: bidRows },
    { data: eventRows },
    { data: squadRows },
    { data: xiRows },
    { data: impactRows },
    { data: evalRows },
    { data: reportRows },
    { data: chatRows },
    { data: tradeRows },
  ] = await Promise.all([
    admin.from("room_settings").select("*").eq("room_id", roomRow.id).maybeSingle(),
    admin.from("room_members").select("*").eq("room_id", roomRow.id),
    admin.from("auctions").select("*").eq("room_id", roomRow.id).maybeSingle(),
    admin.from("auction_players").select("*").eq("room_id", roomRow.id).order("lot_order", { ascending: true }),
    admin.from("bids").select("*").eq("room_id", roomRow.id).order("created_at", { ascending: false }).limit(200),
    admin.from("auction_events").select("*").eq("room_id", roomRow.id).order("created_at", { ascending: false }).limit(200),
    admin.from("team_squads").select("*").eq("room_id", roomRow.id),
    admin.from("playing_xi").select("*").eq("room_id", roomRow.id),
    admin.from("impact_players").select("*").eq("room_id", roomRow.id),
    admin.from("evaluations").select("*").eq("room_id", roomRow.id).order("rank", { ascending: true }),
    admin.from("ai_reports").select("*").eq("room_id", roomRow.id),
    admin.from("chat_messages").select("*").eq("room_id", roomRow.id).order("created_at", { ascending: true }).limit(300),
    admin.from("room_trades").select("*").eq("room_id", roomRow.id).order("created_at", { ascending: false }).limit(100),
  ]);

  if (!settingsRow || !auctionRow) return null;

  const impactByMember = new Map<string, string>();
  for (const r of impactRows ?? []) {
    impactByMember.set(r.member_id, r.player_id);
  }

  const reportByMember = new Map<string, { provider: string; verdict: string; roast: string; roast_level: string }>();
  for (const r of reportRows ?? []) {
    if (r.member_id) reportByMember.set(r.member_id, r);
  }

  const members: StoredMember[] = (memberRows ?? []).map((m) => ({
    id: m.id,
    participantToken: m.participant_token,
    displayName: m.display_name,
    role: m.role,
    franchiseCode: m.franchise_code,
    isHost: m.is_host,
    isKicked: m.is_kicked,
    isConnected: m.is_connected,
    purseRemainingLakhs: m.purse_remaining_lakhs,
    tradeCardsUsed: m.trade_cards_used ?? 0,
    joinedAt: m.joined_at,
    lastSeenAt: m.last_seen_at,
  }));

  const memberNameMap = new Map(members.map((m) => [m.id, m.displayName]));

  return {
    room: {
      id: roomRow.id,
      code: roomRow.code,
      name: roomRow.name,
      hostToken: roomRow.host_token,
      status: roomRow.status,
      themeId: roomRow.theme_id,
      isEntryLocked: roomRow.is_entry_locked,
      createdAt: roomRow.created_at,
      updatedAt: roomRow.updated_at,
    },
    settings: {
      seasonPool: settingsRow.season_pool,
      startingPurseLakhs: settingsRow.starting_purse_lakhs,
      minSquadSize: settingsRow.min_squad_size,
      maxSquadSize: settingsRow.max_squad_size,
      maxOverseas: settingsRow.max_overseas,
      basePriceMode: settingsRow.base_price_mode,
      bidIncrementMode: settingsRow.bid_increment_mode,
      timerDurationSec: settingsRow.timer_duration_sec,
      auctionFormat: settingsRow.auction_format,
      enabledFranchises: settingsRow.enabled_franchises,
      roastLevel: settingsRow.roast_level,
      tradeCardsPerTeam: settingsRow.trade_cards_per_team ?? 3,
    },
    members,
    auction: {
      currentLotIndex: auctionRow.current_lot_index,
      currentPlayerId: auctionRow.current_player_id,
      lotStatus: auctionRow.lot_status,
      currentBidLakhs: auctionRow.current_bid_lakhs,
      highestBidderMemberId: auctionRow.highest_bidder_member_id,
      highestBidderFranchise: auctionRow.highest_bidder_franchise,
      timerDurationSec: auctionRow.timer_duration_sec,
      timerEndsAt: auctionRow.timer_ends_at,
      pausedRemainingMs: auctionRow.paused_remaining_ms,
      autoAdvanceAt:
        roomRow.status === "in_progress" &&
        (auctionRow.lot_status === "sold" || auctionRow.lot_status === "unsold")
          ? new Date(new Date(auctionRow.updated_at).getTime() + 3500).toISOString()
          : null,
      passedMemberIds: auctionRow.passed_member_ids ?? [],
      version: auctionRow.version,
      lastTransitionNote: null,
    },
    lots: (lotRows ?? []).map((l) => ({
      id: l.id,
      playerId: l.player_id,
      lotOrder: l.lot_order,
      basePriceLakhs: l.base_price_lakhs,
      customTimerSec: l.custom_timer_sec,
      status: l.status,
      soldToMemberId: l.sold_to_member_id,
      soldToFranchise: l.sold_to_franchise,
      soldPriceLakhs: l.sold_price_lakhs,
      roundNumber: l.round_number,
      setNo: l.set_no ?? undefined,
      setCode: l.set_code ?? undefined,
      setLabel: l.set_label ?? undefined,
    })),
    bids: (bidRows ?? []).map((b) => ({
      id: b.id,
      playerId: b.player_id,
      memberId: b.member_id,
      franchiseCode: b.franchise_code,
      amountLakhs: b.amount_lakhs,
      createdAt: b.created_at,
    })),
    events: (eventRows ?? []).map((e) => ({
      id: e.id,
      eventType: e.event_type,
      actorMemberId: e.actor_member_id,
      franchiseCode: e.franchise_code,
      playerId: e.player_id,
      amountLakhs: e.amount_lakhs,
      summary: e.summary,
      createdAt: e.created_at,
    })),
    squads: (squadRows ?? []).map((s) => ({
      id: s.id,
      memberId: s.member_id,
      franchiseCode: s.franchise_code,
      playerId: s.player_id,
      purchasePriceLakhs: s.purchase_price_lakhs,
      acquiredAt: s.acquired_at,
      isRetained: Boolean(s.is_retained),
    })),
    trades: (tradeRows ?? []).map((t) => ({
      id: t.id,
      proposerMemberId: t.proposer_member_id,
      proposerFranchise: t.proposer_franchise,
      targetFranchise: t.target_franchise ?? null,
      offerPlayerIds: t.offer_player_ids ?? [],
      offerCashLakhs: t.offer_cash_lakhs ?? 0,
      requestPlayerIds: t.request_player_ids ?? [],
      requestCashLakhs: t.request_cash_lakhs ?? 0,
      note: t.note ?? null,
      status: t.status,
      acceptedByMemberId: t.accepted_by_member_id ?? null,
      acceptedByFranchise: t.accepted_by_franchise ?? null,
      createdAt: t.created_at,
      expiresAt: t.expires_at,
      resolvedAt: t.resolved_at ?? null,
    })),
    submissions: (xiRows ?? []).map((xi) => ({
      memberId: xi.member_id,
      franchiseCode: xi.franchise_code,
      playerIds: xi.player_ids,
      captainId: xi.captain_id,
      viceCaptainId: xi.vice_captain_id,
      impactPlayerId: impactByMember.get(xi.member_id) ?? "",
      submittedAt: xi.submitted_at,
    })),
    evaluations: (evalRows ?? []).map((ev) => {
      const rep = reportByMember.get(ev.member_id);
      const metrics = (ev.metrics ?? {}) as Partial<TeamEvaluation>;
      return {
        memberId: ev.member_id,
        franchiseCode: ev.franchise_code,
        ownerName: memberNameMap.get(ev.member_id) ?? ev.franchise_code,
        rank: ev.rank,
        overallScore: Number(ev.overall_score),
        battingScore: Number(ev.batting_score),
        bowlingScore: Number(ev.bowling_score),
        balanceScore: Number(ev.balance_score),
        formScore: Number(ev.form_score),
        playingXiScore: metrics.playingXiScore ?? Number(ev.overall_score),
        impactPlayerScore: metrics.impactPlayerScore ?? 70,
        overallSquadScore: metrics.overallSquadScore ?? Number(ev.balance_score),
        subScores: metrics.subScores ?? {
          topOrder: 70,
          middleOrder: 70,
          finishing: 70,
          powerplayBowling: 70,
          deathBowling: 70,
          spinAttack: 70,
          allRounders: 70,
          wicketkeeping: 70,
          overseasBalance: 70,
          benchStrength: 70,
          auctionValue: 70,
        },
        selectedCaptain: metrics.selectedCaptain ?? null,
        selectedViceCaptain: metrics.selectedViceCaptain ?? null,
        recommendedCaptain: metrics.recommendedCaptain ?? null,
        playingXiSummary: metrics.playingXiSummary ?? "",
        impactVerdict: metrics.impactVerdict ?? (metrics.bestImpactChoice ?? "N/A"),
        overallSquadVerdict: metrics.overallSquadVerdict ?? "",
        captainVerdict: metrics.captainVerdict ?? "",
        bestBargain: metrics.bestBargain ?? null,
        mostOverpriced: metrics.mostOverpriced ?? null,
        biggestWeakness: metrics.biggestWeakness ?? "N/A",
        bestImpactChoice: metrics.bestImpactChoice ?? "N/A",
        strengths: metrics.strengths ?? [],
        weaknesses: metrics.weaknesses ?? [],
        aiProvider: rep?.provider ?? "deterministic",
        verdict: rep?.verdict ?? "",
        roast: rep?.roast ?? "",
        roastLevel: (rep?.roast_level as RoomSettings["roastLevel"]) ?? settingsRow.roast_level,
      };
    }),
    chatMessages: (chatRows ?? []).map((c) => ({
      id: c.id,
      memberId: c.member_id,
      senderName: c.sender_name,
      senderRole: c.sender_role,
      franchiseCode: c.franchise_code,
      messageType: c.message_type,
      content: c.content,
      gifUrl: c.gif_url,
      createdAt: c.created_at,
    })),
    customPlayers: [],
    chatTimestamps: {},
  };
}

async function syncRoomToSupabase(
  record: StoredRoomRecord,
  syncScope: SyncScope,
  syncedRooms: Set<string>
): Promise<void> {
  const admin = getSupabaseAdmin();
  if (!admin) return;
  const upper = record.room.code.toUpperCase();

  // Fast path for live bids: only upsert auctions + rooms.updated_at + latest bid + latest chat
  if (syncScope === "bid") {
    const latestBid = record.bids[0];
    const currentLot = record.lots[record.auction.currentLotIndex];
    const tasks: Promise<unknown>[] = [
      Promise.resolve(
        admin
          .from("rooms")
          .update({ updated_at: record.room.updatedAt })
          .eq("id", record.room.id)
      ),
      Promise.resolve(
        admin.from("auctions").upsert(
          {
            room_id: record.room.id,
            current_lot_index: record.auction.currentLotIndex,
            current_player_id: record.auction.currentPlayerId,
            lot_status: record.auction.lotStatus,
            current_bid_lakhs: record.auction.currentBidLakhs,
            highest_bidder_member_id: record.auction.highestBidderMemberId,
            highest_bidder_franchise: record.auction.highestBidderFranchise,
            timer_duration_sec: record.auction.timerDurationSec,
            timer_ends_at: record.auction.timerEndsAt,
            paused_remaining_ms: record.auction.pausedRemainingMs,
            passed_member_ids: record.auction.passedMemberIds,
            version: record.auction.version,
            updated_at: record.room.updatedAt,
          },
          { onConflict: "room_id" }
        )
      ),
    ];
    if (latestBid && currentLot) {
      tasks.push(
        Promise.resolve(
          admin.from("bids").upsert({
            id: latestBid.id,
            room_id: record.room.id,
            auction_player_id: currentLot.id,
            player_id: latestBid.playerId,
            member_id: latestBid.memberId,
            franchise_code: latestBid.franchiseCode,
            amount_lakhs: latestBid.amountLakhs,
            created_at: latestBid.createdAt,
          })
        )
      );
    }
    const latestChat = record.chatMessages[record.chatMessages.length - 1];
    if (latestChat) {
      tasks.push(
        Promise.resolve(
          admin.from("chat_messages").upsert({
            id: latestChat.id,
            room_id: record.room.id,
            member_id: latestChat.memberId,
            sender_name: latestChat.senderName,
            sender_role: latestChat.senderRole,
            franchise_code: latestChat.franchiseCode,
            message_type: latestChat.messageType,
            content: latestChat.content,
            gif_url: latestChat.gifUrl,
            created_at: latestChat.createdAt,
          })
        )
      );
    }
    await Promise.all(tasks);
    return;
  }

  // Fast path for chat messages
  if (syncScope === "chat") {
    const latestChat = record.chatMessages[record.chatMessages.length - 1];
    await Promise.all([
      Promise.resolve(
        admin
          .from("rooms")
          .update({ updated_at: record.room.updatedAt })
          .eq("id", record.room.id)
      ),
      latestChat
        ? Promise.resolve(
            admin.from("chat_messages").upsert({
              id: latestChat.id,
              room_id: record.room.id,
              member_id: latestChat.memberId,
              sender_name: latestChat.senderName,
              sender_role: latestChat.senderRole,
              franchise_code: latestChat.franchiseCode,
              message_type: latestChat.messageType,
              content: latestChat.content,
              gif_url: latestChat.gifUrl,
              created_at: latestChat.createdAt,
            })
          )
        : Promise.resolve(null),
    ]);
    return;
  }

  const { error: roomErr } = await admin.from("rooms").upsert({
    id: record.room.id,
    code: record.room.code,
    name: record.room.name,
    host_token: record.room.hostToken,
    status: record.room.status,
    theme_id: record.room.themeId,
    is_entry_locked: record.room.isEntryLocked,
    created_at: record.room.createdAt,
    updated_at: record.room.updatedAt,
  });

  if (roomErr) {
    console.warn(
      "[Supabase] Sync skipped (run supabase/ALL_MIGRATIONS.sql in SQL Editor):",
      roomErr.message
    );
    return;
  }

  if (syncScope === "full") {
    // Ensure all referenced players exist in public.players for FK integrity (once per room or full sync)
    const builtinMap = new Map<string, Player>();
    for (const p of ALL_BUILTIN_PLAYERS) builtinMap.set(p.id, p);
    for (const p of record.customPlayers) builtinMap.set(p.id, p);

    const referencedIds = new Set<string>();
    for (const l of record.lots) referencedIds.add(l.playerId);
    for (const s of record.squads) referencedIds.add(s.playerId);
    if (record.auction.currentPlayerId) referencedIds.add(record.auction.currentPlayerId);

    const playerRows = Array.from(referencedIds)
      .map((id) => builtinMap.get(id))
      .filter((p): p is Player => Boolean(p))
      .map((p) => ({
        id: p.id,
        name: p.name,
        country: p.country,
        is_overseas: p.isOverseas,
        role: p.role,
        batting_style: p.battingStyle,
        bowling_style: p.bowlingStyle,
        base_price_lakhs: p.basePriceLakhs,
        marquee_tier: p.marqueeTier,
        pool_tags: p.poolTags,
        previous_teams: p.previousTeams,
        photo_url: p.photoUrl,
        availability_status: p.availabilityStatus,
        data_completeness: p.dataCompleteness,
        data_source_label: p.dataSourceLabel,
        jersey_number: p.jerseyNumber,
        specialties: p.specialties,
        set_no: p.setNo ?? null,
        set_code: p.setCode ?? null,
        set_label: p.setLabel ?? null,
        capped_status: p.cappedStatus ?? null,
        retained_team: p.retainedTeam ?? null,
        retention_salary_lakhs: p.retentionSalaryLakhs ?? null,
      }));

    if (playerRows.length > 0) {
      await admin.from("players").upsert(playerRows);
    }
    syncedRooms.add(upper);
  }

  const { error: settingsErr } = await admin.from("room_settings").upsert({
    room_id: record.room.id,
    season_pool: record.settings.seasonPool,
    starting_purse_lakhs: record.settings.startingPurseLakhs,
    min_squad_size: record.settings.minSquadSize,
    max_squad_size: record.settings.maxSquadSize,
    max_overseas: record.settings.maxOverseas,
    base_price_mode: record.settings.basePriceMode,
    bid_increment_mode: record.settings.bidIncrementMode,
    timer_duration_sec: record.settings.timerDurationSec,
    auction_format: record.settings.auctionFormat,
    enabled_franchises: record.settings.enabledFranchises,
    roast_level: record.settings.roastLevel,
    trade_cards_per_team: record.settings.tradeCardsPerTeam ?? 3,
    updated_at: record.room.updatedAt,
  });
  if (settingsErr) {
    // Fallback if migration 004 has not been applied to Supabase yet
    await admin.from("room_settings").upsert({
      room_id: record.room.id,
      season_pool: record.settings.seasonPool,
      starting_purse_lakhs: record.settings.startingPurseLakhs,
      min_squad_size: record.settings.minSquadSize,
      max_squad_size: record.settings.maxSquadSize,
      max_overseas: record.settings.maxOverseas,
      base_price_mode: record.settings.basePriceMode,
      bid_increment_mode: record.settings.bidIncrementMode,
      timer_duration_sec: record.settings.timerDurationSec,
      auction_format: record.settings.auctionFormat,
      enabled_franchises: record.settings.enabledFranchises,
      roast_level: record.settings.roastLevel,
      updated_at: record.room.updatedAt,
    });
  }

  if (record.members.length > 0) {
    const { error: membersErr } = await admin.from("room_members").upsert(
      record.members.map((m) => ({
        id: m.id,
        room_id: record.room.id,
        participant_token: m.participantToken,
        display_name: m.displayName,
        role: m.role,
        franchise_code: m.franchiseCode,
        is_host: m.isHost,
        is_kicked: m.isKicked,
        is_connected: m.isConnected,
        purse_remaining_lakhs: m.purseRemainingLakhs,
        trade_cards_used: m.tradeCardsUsed ?? 0,
        joined_at: m.joinedAt,
        last_seen_at: m.lastSeenAt,
      }))
    );
    if (membersErr) {
      await admin.from("room_members").upsert(
        record.members.map((m) => ({
          id: m.id,
          room_id: record.room.id,
          participant_token: m.participantToken,
          display_name: m.displayName,
          role: m.role,
          franchise_code: m.franchiseCode,
          is_host: m.isHost,
          is_kicked: m.isKicked,
          is_connected: m.isConnected,
          purse_remaining_lakhs: m.purseRemainingLakhs,
          joined_at: m.joinedAt,
          last_seen_at: m.lastSeenAt,
        }))
      );
    }
  }

  const { error: aucErr } = await admin.from("auctions").upsert(
    {
      room_id: record.room.id,
      current_lot_index: record.auction.currentLotIndex,
      current_player_id: record.auction.currentPlayerId,
      lot_status: record.auction.lotStatus,
      current_bid_lakhs: record.auction.currentBidLakhs,
      highest_bidder_member_id: record.auction.highestBidderMemberId,
      highest_bidder_franchise: record.auction.highestBidderFranchise,
      timer_duration_sec: record.auction.timerDurationSec,
      timer_ends_at: record.auction.timerEndsAt,
      paused_remaining_ms: record.auction.pausedRemainingMs,
      passed_member_ids: record.auction.passedMemberIds,
      version: record.auction.version,
      updated_at: record.room.updatedAt,
    },
    { onConflict: "room_id" }
  );
  if (aucErr) {
    console.error("[Supabase auctions upsert error]", aucErr.message);
  }

  if (record.lots.length > 0) {
    await admin.from("auction_players").upsert(
      record.lots.map((l) => ({
        id: l.id,
        room_id: record.room.id,
        player_id: l.playerId,
        lot_order: l.lotOrder,
        base_price_lakhs: l.basePriceLakhs,
        custom_timer_sec: l.customTimerSec,
        status: l.status,
        sold_to_member_id: l.soldToMemberId,
        sold_to_franchise: l.soldToFranchise,
        sold_price_lakhs: l.soldPriceLakhs,
        round_number: l.roundNumber,
        set_no: l.setNo ?? null,
        set_code: l.setCode ?? null,
        set_label: l.setLabel ?? null,
      }))
    );
  }

  // Sync team_squads atomically via upsert, removing only players no longer in any squad
  const currentPlayerIds = new Set(record.squads.map((s) => s.playerId));
  const { data: existingSquadRows, error: existingSquadErr } = await admin
    .from("team_squads")
    .select("player_id")
    .eq("room_id", record.room.id);
  if (existingSquadErr) {
    console.error("[supabase sync team_squads select]", existingSquadErr);
  } else if (existingSquadRows && existingSquadRows.length > 0) {
    const removedPlayerIds = existingSquadRows
      .map((row) => row.player_id as string)
      .filter((playerId) => !currentPlayerIds.has(playerId));
    if (removedPlayerIds.length > 0) {
      const { error: deleteErr } = await admin
        .from("team_squads")
        .delete()
        .eq("room_id", record.room.id)
        .in("player_id", removedPlayerIds);
      if (deleteErr) console.error("[supabase sync team_squads delete]", deleteErr);
    }
  }

  if (record.squads.length > 0) {
    const { error: squadUpsertErr } = await admin.from("team_squads").upsert(
      record.squads.map((s) => ({
        id: s.id,
        room_id: record.room.id,
        member_id: s.memberId,
        franchise_code: s.franchiseCode,
        player_id: s.playerId,
        purchase_price_lakhs: s.purchasePriceLakhs,
        acquired_at: s.acquiredAt,
        is_retained: Boolean(s.isRetained),
      })),
      { onConflict: "room_id,player_id" }
    );
    if (squadUpsertErr) console.error("[supabase sync team_squads upsert]", squadUpsertErr);
  }

  if (record.trades && record.trades.length > 0) {
    const { error: tradeErr } = await admin.from("room_trades").upsert(
      record.trades.slice(0, 100).map((t) => ({
        id: t.id,
        room_id: record.room.id,
        proposer_member_id: t.proposerMemberId,
        proposer_franchise: t.proposerFranchise,
        target_franchise: t.targetFranchise,
        offer_player_ids: t.offerPlayerIds,
        offer_cash_lakhs: t.offerCashLakhs,
        request_player_ids: t.requestPlayerIds,
        request_cash_lakhs: t.requestCashLakhs,
        note: t.note,
        status: t.status,
        accepted_by_member_id: t.acceptedByMemberId,
        accepted_by_franchise: t.acceptedByFranchise,
        created_at: t.createdAt,
        expires_at: t.expiresAt,
        resolved_at: t.resolvedAt,
      }))
    );
    if (tradeErr) {
      console.error("[supabase sync room_trades]", tradeErr);
    }
  }

  if (record.chatMessages.length > 0) {
    await admin.from("chat_messages").upsert(
      record.chatMessages.slice(-60).map((c) => ({
        id: c.id,
        room_id: record.room.id,
        member_id: c.memberId,
        sender_name: c.senderName,
        sender_role: c.senderRole,
        franchise_code: c.franchiseCode,
        message_type: c.messageType,
        content: c.content,
        gif_url: c.gifUrl,
        created_at: c.createdAt,
      }))
    );
  }

  if (record.events.length > 0) {
    await admin.from("auction_events").upsert(
      record.events.slice(0, 40).map((e) => ({
        id: e.id,
        room_id: record.room.id,
        event_type: e.eventType,
        actor_member_id: e.actorMemberId,
        franchise_code: e.franchiseCode,
        player_id: e.playerId,
        amount_lakhs: e.amountLakhs,
        summary: e.summary,
        created_at: e.createdAt,
      }))
    );
  }

  if (record.submissions.length > 0) {
    await admin.from("playing_xi").upsert(
      record.submissions.map((sub) => ({
        room_id: record.room.id,
        member_id: sub.memberId,
        franchise_code: sub.franchiseCode,
        player_ids: sub.playerIds,
        captain_id: sub.captainId,
        vice_captain_id: sub.viceCaptainId,
        submitted_at: sub.submittedAt,
      })),
      { onConflict: "room_id,member_id" }
    );
    await admin.from("impact_players").upsert(
      record.submissions.map((sub) => ({
        room_id: record.room.id,
        member_id: sub.memberId,
        franchise_code: sub.franchiseCode,
        player_id: sub.impactPlayerId,
        submitted_at: sub.submittedAt,
      })),
      { onConflict: "room_id,member_id" }
    );
  }

  if (record.evaluations.length > 0) {
    await admin.from("evaluations").upsert(
      record.evaluations.map((ev) => ({
        room_id: record.room.id,
        member_id: ev.memberId,
        franchise_code: ev.franchiseCode,
        rank: ev.rank,
        overall_score: ev.overallScore,
        batting_score: ev.battingScore,
        bowling_score: ev.bowlingScore,
        balance_score: ev.balanceScore,
        form_score: ev.formScore,
        metrics: {
          playingXiScore: ev.playingXiScore,
          impactPlayerScore: ev.impactPlayerScore,
          overallSquadScore: ev.overallSquadScore,
          subScores: ev.subScores,
          selectedCaptain: ev.selectedCaptain,
          selectedViceCaptain: ev.selectedViceCaptain,
          recommendedCaptain: ev.recommendedCaptain,
          playingXiSummary: ev.playingXiSummary,
          impactVerdict: ev.impactVerdict,
          overallSquadVerdict: ev.overallSquadVerdict,
          captainVerdict: ev.captainVerdict,
          bestBargain: ev.bestBargain,
          mostOverpriced: ev.mostOverpriced,
          biggestWeakness: ev.biggestWeakness,
          bestImpactChoice: ev.bestImpactChoice,
          strengths: ev.strengths,
          weaknesses: ev.weaknesses,
        },
      })),
      { onConflict: "room_id,member_id" }
    );

    await admin.from("ai_reports").delete().eq("room_id", record.room.id);
    await admin.from("ai_reports").insert(
      record.evaluations.map((ev) => ({
        room_id: record.room.id,
        member_id: ev.memberId,
        roast_level: ev.roastLevel,
        provider: ev.aiProvider,
        verdict: ev.verdict,
        roast: ev.roast,
      }))
    );
  }
}
