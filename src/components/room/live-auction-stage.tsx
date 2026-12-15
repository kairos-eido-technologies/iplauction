"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import confetti from "canvas-confetti";
import {
  AlertTriangle,
  ArrowLeftRight,
  FastForward,
  Gavel,
  Hand,
  History,
  Info,
  Pause,
  Plane,
  Play,
  RotateCcw,
  SkipForward,
  Square,
  Ticket,
  Timer,
  Undo2,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { FranchiseBadge } from "@/components/franchise-badge";
import { PlayerAvatar } from "@/components/player-avatar";
import { playSoundEffect } from "@/components/sound-effects";
import { FRANCHISE_MAP, ROOM_THEMES, TIMER_OPTIONS } from "@/lib/constants";
import {
  computeNextValidBidLakhs,
  formatCurrencyLakhs,
  getNextBidIncrementLakhs,
} from "@/lib/format";
import type {
  BidIncrementMode,
  FranchiseCode,
  PublicRoomSnapshot,
  RoomMember,
  SquadEntry,
} from "@/types/auction";

interface LiveAuctionStageProps {
  snapshot: PublicRoomSnapshot;
  me: RoomMember;
  soundEnabled: boolean;
  onBid: () => Promise<void>;
  onPass: () => Promise<void>;
  onHostAction: (payload: Record<string, unknown>) => Promise<void>;
  onTick: () => Promise<void>;
  onOpenTradeModal?: (opts?: {
    targetFranchise?: FranchiseCode | null;
    requestPlayerId?: string | null;
    offerPlayerId?: string | null;
  }) => void;
}

export function LiveAuctionStage({
  snapshot,
  me,
  soundEnabled,
  onBid,
  onPass,
  onHostAction,
  onTick,
  onOpenTradeModal,
}: LiveAuctionStageProps) {
  const theme = ROOM_THEMES[snapshot.room.themeId];
  const playersMap = useMemo(
    () => new Map(snapshot.players.map((p) => [p.id, p])),
    [snapshot.players]
  );

  const currentLot = snapshot.lots[snapshot.auction.currentLotIndex];
  const currentPlayer = snapshot.auction.currentPlayerId
    ? playersMap.get(snapshot.auction.currentPlayerId)
    : undefined;

  // Clock offset = serverNow - localNow
  const clockOffsetRef = useRef(0);
  useEffect(() => {
    const serverMs = new Date(snapshot.serverNow).getTime();
    if (!Number.isNaN(serverMs)) {
      clockOffsetRef.current = serverMs - Date.now();
    }
  }, [snapshot.serverNow]);

  const [remainingSec, setRemainingSec] = useState<number>(
    snapshot.auction.timerDurationSec
  );
  const [autoAdvanceSec, setAutoAdvanceSec] = useState<number>(0);
  const lastLotTickRef = useRef<{ version: number; sentAt: number }>({
    version: -1,
    sentAt: 0,
  });
  const lastAdvanceTickRef = useRef<{ version: number; sentAt: number }>({
    version: -1,
    sentAt: 0,
  });
  const tickInFlightRef = useRef(false);
  const onTickRef = useRef(onTick);
  useEffect(() => {
    onTickRef.current = onTick;
  }, [onTick]);
  const prevLotStatusRef = useRef(snapshot.auction.lotStatus);
  const prevBidVersionRef = useRef(snapshot.auction.version);

  const [optimisticBid, setOptimisticBid] = useState<{
    baseVersion: number;
    amountLakhs: number;
    memberId: string;
    franchiseCode: RoomMember["franchiseCode"];
    timerSec: number;
  } | null>(null);
  const optimisticEndsRef = useRef<{ baseVersion: number; endsAtMs: number } | null>(null);
  const [inspectingMemberId, setInspectingMemberId] = useState<string | null>(
    null
  );

  const [biddingBusy, setBiddingBusy] = useState(false);
  const [hostBusy, setHostBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [customPlayerSec, setCustomPlayerSec] = useState("");

  // Active optimistic overlay clears automatically once server snapshot version advances
  const activeOptimistic =
    optimisticBid &&
    optimisticBid.baseVersion === snapshot.auction.version &&
    snapshot.auction.lotStatus === "bidding"
      ? optimisticBid
      : null;

  const displayBidLakhs =
    activeOptimistic?.amountLakhs ?? snapshot.auction.currentBidLakhs;
  const displayBidderId =
    activeOptimistic?.memberId ?? snapshot.auction.highestBidderMemberId;
  const displayBidderFranchise =
    activeOptimistic?.franchiseCode ?? snapshot.auction.highestBidderFranchise;

  // Sound + confetti triggers on status/bid changes
  useEffect(() => {
    if (snapshot.auction.version !== prevBidVersionRef.current) {
      if (
        snapshot.auction.lotStatus === "bidding" &&
        snapshot.auction.currentBidLakhs > 0
      ) {
        playSoundEffect("bid", soundEnabled);
      }
      prevBidVersionRef.current = snapshot.auction.version;
    }

    if (prevLotStatusRef.current !== snapshot.auction.lotStatus) {
      if (snapshot.auction.lotStatus === "sold") {
        playSoundEffect("sold", soundEnabled);
        confetti({
          particleCount: 70,
          spread: 70,
          origin: { y: 0.6 },
        });
      } else if (snapshot.auction.lotStatus === "unsold") {
        playSoundEffect("unsold", soundEnabled);
      }
      prevLotStatusRef.current = snapshot.auction.lotStatus;
    }
  }, [
    snapshot.auction.lotStatus,
    snapshot.auction.version,
    snapshot.auction.currentBidLakhs,
    soundEnabled,
  ]);

  // Synchronized countdown + auto-advance loop
  useEffect(() => {
    const updateClock = () => {
      if (
        snapshot.room.status === "paused" ||
        snapshot.auction.lotStatus === "paused"
      ) {
        const pausedMs = snapshot.auction.pausedRemainingMs ?? 0;
        setRemainingSec(Math.max(0, Math.ceil(pausedMs / 1000)));
        setAutoAdvanceSec(0);
        return;
      }

      const alignedNow = Date.now() + clockOffsetRef.current;

      if (
        snapshot.room.status === "in_progress" &&
        (snapshot.auction.lotStatus === "sold" ||
          snapshot.auction.lotStatus === "unsold") &&
        snapshot.auction.autoAdvanceAt
      ) {
        setRemainingSec(0);
        const advMs =
          new Date(snapshot.auction.autoAdvanceAt).getTime() - alignedNow;
        setAutoAdvanceSec(Math.max(0, Math.ceil(advMs / 1000)));
        const nowLocal = Date.now();
        if (
          advMs <= 0 &&
          !tickInFlightRef.current &&
          (lastAdvanceTickRef.current.version !== snapshot.auction.version ||
            nowLocal - lastAdvanceTickRef.current.sentAt >= 450)
        ) {
          lastAdvanceTickRef.current = {
            version: snapshot.auction.version,
            sentAt: nowLocal,
          };
          tickInFlightRef.current = true;
          onTickRef
            .current()
            .catch(() => {})
            .finally(() => {
              tickInFlightRef.current = false;
            });
        }
        return;
      }

      setAutoAdvanceSec(0);

      if (
        snapshot.room.status !== "in_progress" ||
        snapshot.auction.lotStatus !== "bidding" ||
        (!snapshot.auction.timerEndsAt && !activeOptimistic)
      ) {
        optimisticEndsRef.current = null;
        setRemainingSec(0);
        return;
      }

      let targetMs = snapshot.auction.timerEndsAt
        ? new Date(snapshot.auction.timerEndsAt).getTime()
        : 0;
      if (activeOptimistic) {
        if (
          !optimisticEndsRef.current ||
          optimisticEndsRef.current.baseVersion !== activeOptimistic.baseVersion
        ) {
          optimisticEndsRef.current = {
            baseVersion: activeOptimistic.baseVersion,
            endsAtMs:
              alignedNow + activeOptimistic.timerSec * 1000,
          };
        }
        targetMs = optimisticEndsRef.current.endsAtMs;
      } else {
        optimisticEndsRef.current = null;
      }
      const diffMs = targetMs - alignedNow;
      const sec = Math.max(0, Math.ceil(diffMs / 1000));
      setRemainingSec(sec);

      const nowLocal = Date.now();
      if (
        diffMs <= 0 &&
        !activeOptimistic &&
        !tickInFlightRef.current &&
        (lastLotTickRef.current.version !== snapshot.auction.version ||
          nowLocal - lastLotTickRef.current.sentAt >= 450)
      ) {
        lastLotTickRef.current = {
          version: snapshot.auction.version,
          sentAt: nowLocal,
        };
        tickInFlightRef.current = true;
        onTickRef
          .current()
          .catch(() => {})
          .finally(() => {
            tickInFlightRef.current = false;
          });
      }
    };

    updateClock();
    const interval = setInterval(updateClock, 100);
    return () => clearInterval(interval);
  }, [
    snapshot.room.status,
    snapshot.auction.lotStatus,
    snapshot.auction.timerEndsAt,
    snapshot.auction.autoAdvanceAt,
    snapshot.auction.pausedRemainingMs,
    snapshot.auction.version,
    activeOptimistic,
  ]);

  // My squad & bidding eligibility calculations (memoized so 100ms timer ticks stay light)
  const squadsByMemberId = useMemo(() => {
    const map = new Map<string, SquadEntry[]>();
    for (const s of snapshot.squads) {
      const list = map.get(s.memberId);
      if (list) list.push(s);
      else map.set(s.memberId, [s]);
    }
    return map;
  }, [snapshot.squads]);

  const mySquad = useMemo(
    () => squadsByMemberId.get(me.id) ?? [],
    [squadsByMemberId, me.id]
  );
  const myOverseasCount = useMemo(
    () =>
      mySquad.filter((s) => playersMap.get(s.playerId)?.isOverseas).length,
    [mySquad, playersMap]
  );
  const remainingSlots = Math.max(
    0,
    snapshot.settings.maxSquadSize - mySquad.length
  );
  const myReservedTradeCashLakhs = (snapshot.trades ?? [])
    .filter((t) => t.status === "open" && t.proposerMemberId === me.id)
    .reduce((sum, t) => sum + (t.offerCashLakhs ?? 0), 0);
  const myFreePurseLakhs = Math.max(
    0,
    me.purseRemainingLakhs - myReservedTradeCashLakhs
  );

  const hasHighestBid = Boolean(displayBidderId);
  const nextValidBidLakhs = currentLot
    ? computeNextValidBidLakhs(
        displayBidLakhs,
        currentLot.basePriceLakhs,
        hasHighestBid,
        snapshot.settings.bidIncrementMode
      )
    : 0;

  const incrementLakhs = getNextBidIncrementLakhs(
    displayBidLakhs || (currentLot?.basePriceLakhs ?? 0),
    snapshot.settings.bidIncrementMode
  );

  let bidDisabledReason: string | null = null;
  if (me.role !== "player" || !me.franchiseCode) {
    bidDisabledReason = "Spectators cannot place bids";
  } else if (
    snapshot.room.status === "paused" ||
    snapshot.auction.lotStatus === "paused"
  ) {
    bidDisabledReason = "Auction is PAUSED";
  } else if (snapshot.auction.lotStatus !== "bidding") {
    bidDisabledReason = "Bidding closed for this lot";
  } else if (displayBidderId === me.id) {
    bidDisabledReason = "You hold the highest bid";
  } else if (mySquad.length >= snapshot.settings.maxSquadSize) {
    bidDisabledReason = `Squad Full (${mySquad.length}/${snapshot.settings.maxSquadSize})`;
  } else if (
    currentPlayer?.isOverseas &&
    myOverseasCount >= snapshot.settings.maxOverseas
  ) {
    bidDisabledReason = `Overseas Limit (${myOverseasCount}/${snapshot.settings.maxOverseas})`;
  } else if (myFreePurseLakhs < nextValidBidLakhs) {
    bidDisabledReason =
      myReservedTradeCashLakhs > 0
        ? `Free Purse ${formatCurrencyLakhs(myFreePurseLakhs)} (${formatCurrencyLakhs(myReservedTradeCashLakhs)} in Trade)`
        : `Insufficient Purse (${formatCurrencyLakhs(me.purseRemainingLakhs)})`;
  }

  const highestBidderMember = displayBidderId
    ? snapshot.members.find((m) => m.id === displayBidderId)
    : null;

  const currentLotBids = currentPlayer
    ? snapshot.bids.filter((b) => b.playerId === currentPlayer.id).slice(0, 8)
    : [];

  const { pendingLotsCount, unsoldCount } = useMemo(() => {
    let pending = 0;
    let unsold = 0;
    for (const l of snapshot.lots) {
      if (l.status === "pending") pending++;
      else if (l.status === "unsold" || l.status === "skipped") unsold++;
    }
    return { pendingLotsCount: pending, unsoldCount: unsold };
  }, [snapshot.lots]);

  const availableSets = useMemo(() => {
    const map = new Map<number, { setNo: number; label: string; pending: number }>();
    for (const lot of snapshot.lots) {
      if (lot.setNo === undefined) continue;
      const entry = map.get(lot.setNo) ?? {
        setNo: lot.setNo,
        label: lot.setLabel ?? `Set ${lot.setNo}`,
        pending: 0,
      };
      if (lot.status === "pending") entry.pending += 1;
      map.set(lot.setNo, entry);
    }
    return Array.from(map.values()).sort((a, b) => a.setNo - b.setNo);
  }, [snapshot.lots]);

  const handleBidClick = async () => {
    if (bidDisabledReason || biddingBusy || !me.franchiseCode) return;
    setBiddingBusy(true);
    setActionError(null);
    const timerSec =
      currentLot?.customTimerSec ?? snapshot.auction.timerDurationSec;
    setOptimisticBid({
      baseVersion: snapshot.auction.version,
      amountLakhs: nextValidBidLakhs,
      memberId: me.id,
      franchiseCode: me.franchiseCode,
      timerSec,
    });
    playSoundEffect("bid", soundEnabled);
    try {
      await onBid();
    } catch (err) {
      setOptimisticBid(null);
      setActionError(err instanceof Error ? err.message : "Bid failed");
    } finally {
      setBiddingBusy(false);
    }
  };

  const handlePassClick = async () => {
    if (biddingBusy) return;
    setBiddingBusy(true);
    setActionError(null);
    try {
      await onPass();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Pass failed");
    } finally {
      setBiddingBusy(false);
    }
  };

  const runHost = async (payload: Record<string, unknown>) => {
    setHostBusy(true);
    setActionError(null);
    try {
      await onHostAction(payload);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Host action failed");
    } finally {
      setHostBusy(false);
    }
  };

  const timerUrgent = remainingSec <= 5 && snapshot.auction.lotStatus === "bidding";
  const timerPercent = Math.min(
    100,
    Math.round(
      (remainingSec / Math.max(1, snapshot.auction.timerDurationSec)) * 100
    )
  );

  return (
    <div className="space-y-4 pb-28 lg:pb-6">
      {/* Paused Banner */}
      <AnimatePresence>
        {(snapshot.room.status === "paused" ||
          snapshot.auction.lotStatus === "paused") && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="flex items-center justify-between rounded-2xl border border-amber-400/50 bg-amber-400/15 px-4 py-3 text-amber-200"
          >
            <div className="flex items-center gap-2.5 font-bold">
              <Pause className="h-5 w-5 text-amber-400" />
              <span>AUCTION PAUSED BY HOST — Bidding is locked.</span>
            </div>
            {me.isHost && (
              <Button
                size="sm"
                onClick={() => runHost({ action: "resume_auction" })}
                disabled={hostBusy}
              >
                Resume
              </Button>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Player Broadcast Card + Bidding Area */}
      {currentPlayer && currentLot ? (
        <Card
          className="relative overflow-hidden border-white/15 shadow-2xl"
          style={{
            background: theme.cardBg,
            borderColor: theme.borderSubtle,
          }}
        >
          {/* Top Progress & Lot Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-2.5 text-xs bg-slate-950/40">
            <div className="flex flex-wrap items-center gap-2">
              {currentLot.setLabel && (
                <Badge variant="emerald">{currentLot.setLabel}</Badge>
              )}
              <Badge variant="gold">
                LOT #{snapshot.auction.currentLotIndex + 1} /{" "}
                {snapshot.lots.length}
              </Badge>
              <Badge variant="muted">Round {currentLot.roundNumber}</Badge>
              <span className="text-slate-400 hidden sm:inline">
                {pendingLotsCount} pending • {unsoldCount} unsold
              </span>
            </div>

            {/* Data Provenance Badge */}
            <div className="flex items-center gap-1.5 text-[11px] text-slate-300">
              <Info className="h-3.5 w-3.5 text-sky-400" />
              <span>{currentPlayer.dataSourceLabel}</span>
            </div>
          </div>

          <CardContent className="p-4 sm:p-6">
            <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
              {/* Player Portrait + Profile */}
              <div className="lg:col-span-7 space-y-4">
                <div className="flex flex-col sm:flex-row gap-4 sm:gap-5 items-center sm:items-start">
                  <PlayerAvatar player={currentPlayer} size="lg" />

                  <div className="flex-1 text-center sm:text-left space-y-2.5 min-w-0">
                    <div>
                      <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                        <Badge
                          variant={
                            currentPlayer.isOverseas ? "sky" : "emerald"
                          }
                        >
                          {currentPlayer.country}
                          {currentPlayer.isOverseas ? " (Overseas)" : " (Domestic)"}
                        </Badge>
                        <Badge variant="gold">
                          Base {formatCurrencyLakhs(currentLot.basePriceLakhs)}
                        </Badge>
                      </div>
                      <h2 className="mt-2 text-2xl font-black tracking-tight text-white sm:text-3xl">
                        {currentPlayer.name}
                      </h2>
                      <p className="text-xs sm:text-sm text-slate-300">
                        {currentPlayer.battingStyle} •{" "}
                        {currentPlayer.bowlingStyle}
                      </p>
                    </div>

                    {/* Specialties */}
                    <div className="flex flex-wrap justify-center sm:justify-start gap-1.5">
                      {currentPlayer.specialties.map((sp) => (
                        <span
                          key={sp}
                          className="rounded-lg border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] font-semibold text-slate-200"
                        >
                          {sp}
                        </span>
                      ))}
                    </div>

                    {/* Previous IPL Teams */}
                    {currentPlayer.previousTeams.length > 0 && (
                      <div className="text-xs text-slate-400">
                        Previous IPL Teams:{" "}
                        <span className="font-semibold text-slate-200">
                          {currentPlayer.previousTeams.join(", ")}
                        </span>
                      </div>
                    )}

                    {/* Recent Form */}
                    <div className="rounded-xl border border-white/10 bg-slate-950/50 px-3 py-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-300">
                          Recent Form Index
                        </span>
                        <span className="font-black text-amber-400">
                          {currentPlayer.stats.recentFormRating !== null
                            ? `${currentPlayer.stats.recentFormRating}/100`
                            : "Unavailable"}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        {currentPlayer.stats.recentFormSummary ??
                          "No recent form summary available."}
                      </p>
                    </div>
                  </div>
                </div>

                {/* IPL Career Stats Grid */}
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {[
                    { label: "Matches", val: currentPlayer.stats.matches },
                    { label: "Runs", val: currentPlayer.stats.runs },
                    { label: "Bat Avg", val: currentPlayer.stats.battingAvg },
                    { label: "Strike Rate", val: currentPlayer.stats.strikeRate },
                    { label: "Wickets", val: currentPlayer.stats.wickets },
                    { label: "Economy", val: currentPlayer.stats.economy },
                  ].map((st) => (
                    <div
                      key={st.label}
                      className="rounded-xl border border-white/10 bg-slate-950/60 p-2.5 text-center"
                    >
                      <div className="text-[10px] uppercase tracking-wider text-slate-400">
                        {st.label}
                      </div>
                      <div className="mt-0.5 text-sm sm:text-base font-black text-white">
                        {st.val !== null && st.val !== undefined ? st.val : "N/A"}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Extra Career Milestones + Season Snapshots */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 rounded-xl bg-slate-950/40 px-3 py-2 border border-white/5">
                  <span>
                    HS: <strong className="text-slate-200">{currentPlayer.stats.highestScore ?? "N/A"}</strong> • 50s/100s:{" "}
                    <strong className="text-slate-200">
                      {currentPlayer.stats.fifties ?? "—"}/{currentPlayer.stats.hundreds ?? "—"}
                    </strong>{" "}
                    • Best Bowl:{" "}
                    <strong className="text-slate-200">{currentPlayer.stats.bestBowling ?? "N/A"}</strong>
                  </span>
                  {currentPlayer.stats.seasonStats.length > 0 && (
                    <span className="text-amber-300/90 font-medium">
                      Latest ({currentPlayer.stats.seasonStats[0].season}):{" "}
                      {currentPlayer.stats.seasonStats[0].runs !== undefined
                        ? `${currentPlayer.stats.seasonStats[0].runs} runs (SR ${currentPlayer.stats.seasonStats[0].strikeRate ?? "—"})`
                        : `${currentPlayer.stats.seasonStats[0].wickets ?? 0} wkts (Econ ${currentPlayer.stats.seasonStats[0].economy ?? "—"})`}
                    </span>
                  )}
                </div>
              </div>

              {/* Right Column: Countdown Timer + Live Highest Bid + Desktop Bid CTA */}
              <div className="lg:col-span-5 space-y-4">
                {/* Countdown Timer */}
                <div
                  className={`rounded-2xl border p-4 transition ${
                    timerUrgent
                      ? "border-rose-500/70 bg-rose-950/40 animate-pulse"
                      : "border-white/15 bg-slate-950/75"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-300">
                      <Timer className="h-4 w-4 text-amber-400" />
                      {snapshot.auction.lotStatus === "paused"
                        ? "Timer Paused"
                        : snapshot.auction.lotStatus === "bidding"
                        ? "Auction Clock"
                        : "Lot Finalized"}
                    </span>
                    <span
                      className={`text-4xl font-black tabular-nums ${
                        timerUrgent ? "text-rose-400" : "text-white"
                      }`}
                      style={
                        !timerUrgent ? { color: theme.timerColor } : undefined
                      }
                    >
                      {remainingSec}s
                    </span>
                  </div>
                  <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full transition-all duration-200 rounded-full"
                      style={{
                        width: `${timerPercent}%`,
                        backgroundColor: timerUrgent
                          ? "#F43F5E"
                          : theme.accentPrimary,
                      }}
                    />
                  </div>
                </div>

                {/* Current Highest Bid Box */}
                <div className="rounded-2xl border border-white/15 bg-slate-950/75 p-4 space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>
                      {hasHighestBid ? "CURRENT HIGHEST BID" : "OPENING BID"}
                    </span>
                    <span>
                      Next +{formatCurrencyLakhs(incrementLakhs)}
                    </span>
                  </div>

                  <motion.div
                    key={displayBidLakhs}
                    initial={{ scale: 0.94, opacity: 0.7 }}
                    animate={{ scale: 1, opacity: 1 }}
                    className="text-4xl font-black tracking-tight text-amber-400 tabular-nums"
                  >
                    {hasHighestBid
                      ? formatCurrencyLakhs(displayBidLakhs)
                      : formatCurrencyLakhs(currentLot.basePriceLakhs)}
                  </motion.div>

                  {displayBidderFranchise ? (
                    <div className="flex items-center justify-between rounded-xl border border-white/10 bg-white/5 p-2.5">
                      <FranchiseBadge
                        code={displayBidderFranchise}
                        size="sm"
                        showName
                      />
                      <div className="text-right">
                        <div className="text-[10px] uppercase text-slate-400">
                          Leading Owner
                        </div>
                        <div className="text-xs font-bold text-white">
                          {highestBidderMember?.displayName}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-white/15 p-2.5 text-center text-xs text-slate-400">
                      No bids placed yet — open at base price{" "}
                      <strong className="text-white">
                        {formatCurrencyLakhs(currentLot.basePriceLakhs)}
                      </strong>
                    </div>
                  )}
                </div>

                {/* SOLD / UNSOLD Dramatic Reveal */}
                <AnimatePresence>
                  {snapshot.auction.lotStatus === "sold" &&
                    currentLot.soldToFranchise && (
                      <motion.div
                        initial={{ scale: 0.8, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="rounded-2xl border-2 border-emerald-400 bg-gradient-to-br from-emerald-500/25 to-slate-950 p-4 text-center shadow-xl shadow-emerald-500/20 space-y-2"
                      >
                        <div className="text-xs font-black uppercase tracking-[0.25em] text-emerald-300">
                          HAMMER DOWN
                        </div>
                        <div className="text-3xl font-black text-white">
                          SOLD!
                        </div>
                        <div className="flex items-center justify-center gap-3 pt-1">
                          <FranchiseBadge
                            code={currentLot.soldToFranchise}
                            size="md"
                          />
                          <div className="text-left">
                            <div className="text-sm font-bold text-white">
                              {FRANCHISE_MAP[currentLot.soldToFranchise].name}
                            </div>
                            <div className="text-xs font-semibold text-emerald-300">
                              {formatCurrencyLakhs(currentLot.soldPriceLakhs)}
                            </div>
                          </div>
                        </div>
                        {autoAdvanceSec > 0 && (
                          <div className="text-[11px] font-bold text-emerald-200/90 pt-1">
                            Next random player in {autoAdvanceSec}s...
                          </div>
                        )}
                      </motion.div>
                    )}

                  {snapshot.auction.lotStatus === "unsold" && (
                    <motion.div
                      initial={{ scale: 0.85, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ opacity: 0 }}
                      className="rounded-2xl border-2 border-rose-500/60 bg-rose-950/40 p-4 text-center space-y-1"
                    >
                      <div className="text-2xl font-black tracking-widest text-rose-400">
                        UNSOLD
                      </div>
                      <p className="text-xs text-slate-300">
                        {autoAdvanceSec > 0
                          ? `Next random player in ${autoAdvanceSec}s...`
                          : "Host can re-auction unsold players in the accelerated round."}
                      </p>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Desktop Owner Bidding Buttons */}
                {me.role === "player" && (
                  <div className="hidden lg:block space-y-2.5">
                    <div className="grid grid-cols-3 gap-2.5">
                      <Button
                        size="xl"
                        disabled={Boolean(bidDisabledReason) || biddingBusy}
                        onClick={handleBidClick}
                        className="col-span-2 gap-2"
                        style={
                          !bidDisabledReason
                            ? { background: theme.buttonGradient, color: "#0B1220" }
                            : undefined
                        }
                      >
                        <Gavel className="h-5 w-5" />
                        BID {formatCurrencyLakhs(nextValidBidLakhs)}
                      </Button>
                      <Button
                        size="xl"
                        variant="outline"
                        disabled={
                          biddingBusy ||
                          snapshot.auction.lotStatus !== "bidding" ||
                          snapshot.auction.highestBidderMemberId === me.id
                        }
                        onClick={handlePassClick}
                        className="gap-1.5"
                      >
                        <Hand className="h-4 w-4" />
                        PASS
                      </Button>
                    </div>
                    <div className="flex items-center justify-between text-xs text-slate-300 px-1">
                      <span>
                        Purse Left:{" "}
                        <strong className="text-amber-300">
                          {formatCurrencyLakhs(me.purseRemainingLakhs)}
                        </strong>
                      </span>
                      <span>
                        Slots Left: <strong className="text-white">{remainingSlots}</strong> • OS:{" "}
                        <strong className="text-white">
                          {myOverseasCount}/{snapshot.settings.maxOverseas}
                        </strong>
                      </span>
                    </div>
                    {bidDisabledReason && (
                      <p className="text-center text-xs font-medium text-amber-300/90">
                        {bidDisabledReason}
                      </p>
                    )}
                  </div>
                )}

                {actionError && (
                  <div className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>{actionError}</span>
                  </div>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-8 text-center space-y-3">
            <h3 className="text-2xl font-black text-white">
              Auction Queue Complete
            </h3>
            <p className="text-sm text-slate-400">
              All scheduled players have been auctioned. Head to Playing XI
              selection or re-auction unsold players from History!
            </p>
          </CardContent>
        </Card>
      )}

      {/* Host Live Control Bar */}
      {me.isHost && (
        <Card className="border-amber-400/25 bg-slate-950/75">
          <CardContent className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wider text-amber-400">
                Host Auctioneer Controls
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {snapshot.room.status === "in_progress" ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={hostBusy}
                    onClick={() => runHost({ action: "pause_auction" })}
                    className="gap-1.5"
                  >
                    <Pause className="h-3.5 w-3.5" />
                    Pause
                  </Button>
                ) : snapshot.room.status === "paused" ? (
                  <Button
                    size="sm"
                    variant="emerald"
                    disabled={hostBusy}
                    onClick={() => runHost({ action: "resume_auction" })}
                    className="gap-1.5"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Resume
                  </Button>
                ) : null}

                <Button
                  size="sm"
                  disabled={hostBusy}
                  onClick={() => runHost({ action: "next_player" })}
                  className="gap-1.5"
                >
                  <FastForward className="h-3.5 w-3.5" />
                  Next Player
                </Button>

                <Button
                  size="sm"
                  variant="outline"
                  disabled={hostBusy || !currentLot}
                  onClick={() => runHost({ action: "skip_player" })}
                  className="gap-1.5"
                >
                  <SkipForward className="h-3.5 w-3.5" />
                  Skip
                </Button>

                {unsoldCount > 0 && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={hostBusy}
                    onClick={() => runHost({ action: "re_auction_unsold" })}
                    className="gap-1.5"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Re-auction Unsold ({unsoldCount})
                  </Button>
                )}

                <Button
                  size="sm"
                  variant="outline"
                  disabled={hostBusy || currentLotBids.length === 0}
                  onClick={() =>
                    runHost({ action: "correct_mistake", mode: "undo_last_bid" })
                  }
                  className="gap-1.5"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                  Undo Last Bid
                </Button>

                <Button
                  size="sm"
                  variant="outline"
                  disabled={hostBusy || snapshot.squads.length === 0}
                  onClick={() =>
                    runHost({
                      action: "correct_mistake",
                      mode: "revert_last_sale",
                    })
                  }
                  className="gap-1.5"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Revert Last Sale
                </Button>

                <Button
                  size="sm"
                  variant="destructive"
                  disabled={hostBusy}
                  onClick={() => runHost({ action: "end_auction" })}
                  className="gap-1.5"
                >
                  <Square className="h-3.5 w-3.5" />
                  End Auction
                </Button>
              </div>
            </div>

            {/* Per-player timer & increment override */}
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10 text-xs">
              <span className="text-slate-400 font-semibold">
                Player Timer:
              </span>
              {TIMER_OPTIONS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  disabled={!currentPlayer || hostBusy}
                  onClick={() =>
                    runHost({
                      action: "set_timer",
                      timerDurationSec: sec,
                      lotPlayerId: currentPlayer?.id,
                    })
                  }
                  className="rounded-lg border border-white/15 px-2.5 py-1 hover:bg-white/10 text-slate-200 cursor-pointer"
                >
                  {sec}s
                </button>
              ))}
              <input
                type="number"
                min={5}
                max={120}
                placeholder="Custom s"
                value={customPlayerSec}
                onChange={(e) => setCustomPlayerSec(e.target.value)}
                className="w-20 rounded-lg border border-white/15 bg-slate-900 px-2 py-1 text-xs text-white"
              />
              <button
                type="button"
                disabled={!customPlayerSec || !currentPlayer || hostBusy}
                onClick={() => {
                  runHost({
                    action: "set_timer",
                    timerDurationSec: Number(customPlayerSec),
                    lotPlayerId: currentPlayer?.id,
                  });
                  setCustomPlayerSec("");
                }}
                className="rounded-lg bg-white/10 px-2.5 py-1 font-semibold text-white hover:bg-white/20 cursor-pointer"
              >
                Set
              </button>

              <span className="ml-auto text-slate-400 font-semibold">
                Trade Cards:
              </span>
              <select
                value={snapshot.settings.tradeCardsPerTeam ?? 3}
                disabled={hostBusy}
                onChange={(e) =>
                  runHost({
                    action: "set_trade_cards",
                    tradeCardsPerTeam: Number(e.target.value),
                  })
                }
                className="rounded-lg border border-white/15 bg-slate-900 px-2 py-1 text-xs text-emerald-300"
              >
                {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                  <option key={n} value={n}>
                    {n === 0 ? "0 (Off)" : `${n} Cards`}
                  </option>
                ))}
              </select>

              <span className="text-slate-400 font-semibold">
                Increment:
              </span>
              <select
                value={snapshot.settings.bidIncrementMode}
                onChange={(e) =>
                  runHost({
                    action: "set_increment",
                    bidIncrementMode: e.target.value as BidIncrementMode,
                  })
                }
                className="rounded-lg border border-white/15 bg-slate-900 px-2 py-1 text-xs text-white"
              >
                <option value="ipl_tiered">IPL Tiered</option>
                <option value="fixed_25l">Fixed ₹25L</option>
                <option value="fixed_50l">Fixed ₹50L</option>
                <option value="fixed_100l">Fixed ₹1Cr</option>
              </select>

              {availableSets.length > 0 && (
                <select
                  value=""
                  disabled={hostBusy}
                  onChange={(e) => {
                    if (!e.target.value) return;
                    runHost({
                      action: "jump_to_set",
                      setNo: Number(e.target.value),
                    });
                  }}
                  className="rounded-lg border border-white/15 bg-slate-900 px-2 py-1 text-xs text-amber-300 max-w-[210px]"
                >
                  <option value="">Jump to Set...</option>
                  {availableSets
                    .filter((s) => s.pending > 0)
                    .map((s) => (
                      <option key={s.setNo} value={s.setNo}>
                        {s.label} ({s.pending} left)
                      </option>
                    ))}
                </select>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Live All-Franchises Purses & Squads Strip */}
      <Card className="bg-slate-900/75 border-white/10">
        <CardContent className="p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-2 font-bold uppercase tracking-wider text-slate-300">
              <Users className="h-4 w-4 text-emerald-400" />
              All Franchises — Remaining Purse, Squad Prices &amp; Trade Cards
            </span>
            {onOpenTradeModal &&
              me.role === "player" &&
              (snapshot.settings.tradeCardsPerTeam ?? 3) > 0 &&
              (snapshot.room.status === "in_progress" ||
                snapshot.room.status === "paused") && (
                <button
                  type="button"
                  onClick={() => onOpenTradeModal()}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-400/40 bg-amber-400/15 px-2.5 py-1 text-[11px] font-bold text-amber-300 hover:bg-amber-400/25 cursor-pointer"
                >
                  <ArrowLeftRight className="h-3 w-3" />
                  Propose Trade (
                  {Math.max(
                    0,
                    (snapshot.settings.tradeCardsPerTeam ?? 3) -
                      (me.tradeCardsUsed ?? 0)
                  )}
                  /{snapshot.settings.tradeCardsPerTeam ?? 3})
                </button>
              )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
            {snapshot.members
              .filter((m) => !m.isKicked && m.role === "player" && m.franchiseCode)
              .map((owner) => {
                const sq = squadsByMemberId.get(owner.id) ?? [];
                const osCount = sq.filter(
                  (s) => playersMap.get(s.playerId)?.isOverseas
                ).length;
                const cardLimit = snapshot.settings.tradeCardsPerTeam ?? 3;
                const cardsLeft = Math.max(0, cardLimit - (owner.tradeCardsUsed ?? 0));
                const isSquadFull = sq.length >= snapshot.settings.maxSquadSize;
                const isOsFull = osCount >= snapshot.settings.maxOverseas;
                const isLowPurse = owner.purseRemainingLakhs < 30;
                return (
                  <button
                    key={owner.id}
                    type="button"
                    onClick={() => setInspectingMemberId(owner.id)}
                    className={`flex flex-col gap-1.5 rounded-xl border p-2.5 text-left transition cursor-pointer ${
                      owner.id === me.id
                        ? "border-amber-400/60 bg-amber-400/10"
                        : isSquadFull || isLowPurse
                        ? "border-rose-500/30 bg-slate-950/40 opacity-80"
                        : "border-white/10 bg-slate-950/60 hover:border-white/30"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <FranchiseBadge code={owner.franchiseCode!} size="xs" />
                      <span className="truncate text-[11px] font-bold text-white">
                        {owner.franchiseCode}
                      </span>
                      <span
                        className={`text-[10px] ml-auto font-semibold ${
                          isSquadFull ? "text-rose-400" : "text-slate-400"
                        }`}
                      >
                        {sq.length}/{snapshot.settings.maxSquadSize}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span
                        className={`font-black ${
                          isLowPurse ? "text-rose-400" : "text-emerald-400"
                        }`}
                      >
                        {formatCurrencyLakhs(owner.purseRemainingLakhs)}
                      </span>
                      <span
                        className={`text-[10px] font-semibold ${
                          isOsFull ? "text-amber-400" : "text-sky-300"
                        }`}
                      >
                        OS {osCount}/{snapshot.settings.maxOverseas}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-amber-300/90 font-semibold">
                      <span className="inline-flex items-center gap-1">
                        <Ticket className="h-2.5 w-2.5" />
                        {cardsLeft}/{cardLimit} Cards
                      </span>
                      <span className="text-slate-400">Tap squad</span>
                    </div>
                    {(isSquadFull || isOsFull || isLowPurse) && (
                      <div className="text-[9px] font-extrabold uppercase tracking-wider text-rose-300">
                        {isSquadFull
                          ? "Squad Full"
                          : isLowPurse
                          ? "Out of Purse"
                          : "OS Limit Max"}
                      </div>
                    )}
                  </button>
                );
              })}
          </div>
        </CardContent>
      </Card>

      {/* Quick Squad Inspection Modal */}
      {inspectingMemberId && (() => {
        const owner = snapshot.members.find((m) => m.id === inspectingMemberId);
        if (!owner || !owner.franchiseCode) return null;
        const list = snapshot.squads.filter((s) => s.memberId === owner.id);
        const spentLakhs = list.reduce((acc, s) => acc + s.purchasePriceLakhs, 0);
        const cardLimit = snapshot.settings.tradeCardsPerTeam ?? 3;
        const ownerCardsLeft = Math.max(0, cardLimit - (owner.tradeCardsUsed ?? 0));
        const myCardsLeft = Math.max(0, cardLimit - (me.tradeCardsUsed ?? 0));
        const canTradeWithOwner =
          Boolean(onOpenTradeModal) &&
          me.role === "player" &&
          cardLimit > 0 &&
          myCardsLeft > 0 &&
          (snapshot.room.status === "in_progress" ||
            snapshot.room.status === "paused") &&
          (owner.id === me.id || ownerCardsLeft > 0);
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
            <div className="w-full max-w-2xl rounded-2xl border border-white/15 bg-slate-950 p-5 shadow-2xl max-h-[82vh] flex flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                <div className="flex items-center gap-3">
                  <FranchiseBadge code={owner.franchiseCode} size="md" showName />
                  <div className="text-xs text-slate-400">
                    Owner: <strong className="text-white">{owner.displayName}</strong> • Remaining{" "}
                    <strong className="text-emerald-400">
                      {formatCurrencyLakhs(owner.purseRemainingLakhs)}
                    </strong>{" "}
                    • Spent{" "}
                    <strong className="text-amber-300">
                      {formatCurrencyLakhs(spentLakhs)}
                    </strong>{" "}
                    • Cards{" "}
                    <strong className="text-amber-300">
                      {ownerCardsLeft}/{cardLimit}
                    </strong>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {canTradeWithOwner && owner.id !== me.id && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        setInspectingMemberId(null);
                        onOpenTradeModal?.({
                          targetFranchise: owner.franchiseCode!,
                        });
                      }}
                      className="gap-1.5"
                    >
                      <ArrowLeftRight className="h-3.5 w-3.5" />
                      Propose Trade
                    </Button>
                  )}
                  <button
                    type="button"
                    onClick={() => setInspectingMemberId(null)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              </div>
              <div className="mt-3 overflow-y-auto grid gap-2 sm:grid-cols-2">
                {list.length === 0 ? (
                  <p className="text-sm text-slate-400 py-6 col-span-2 text-center">
                    No players in squad yet.
                  </p>
                ) : (
                  list.map((item) => {
                    const p = playersMap.get(item.playerId);
                    if (!p) return null;
                    return (
                      <div
                        key={item.id}
                        className="flex items-center justify-between rounded-xl border border-white/10 bg-slate-900/70 p-2.5 text-xs"
                      >
                        <div className="min-w-0 pr-2">
                          <div className="flex items-center gap-1.5">
                            <Badge variant="muted" className="px-1.5 py-0 text-[10px]">
                              {p.role}
                            </Badge>
                            <Badge
                              variant={item.isRetained ? "sky" : "emerald"}
                              className="px-1.5 py-0 text-[10px]"
                            >
                              {item.isRetained ? "RETAINED" : "AUCTION"}
                            </Badge>
                            {p.isOverseas && <Plane className="h-3 w-3 text-sky-400" />}
                          </div>
                          <div className="mt-1 font-bold text-white truncate">
                            {p.name}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-black text-amber-400">
                            {formatCurrencyLakhs(item.purchasePriceLakhs)}
                          </span>
                          {canTradeWithOwner && (
                            <button
                              type="button"
                              onClick={() => {
                                setInspectingMemberId(null);
                                onOpenTradeModal?.(
                                  owner.id === me.id
                                    ? { offerPlayerId: p.id }
                                    : {
                                        targetFranchise: owner.franchiseCode!,
                                        requestPlayerId: p.id,
                                      }
                                );
                              }}
                              className="rounded-md border border-amber-400/40 bg-amber-400/10 px-1.5 py-0.5 text-[10px] font-bold text-amber-300 hover:bg-amber-400/20 cursor-pointer"
                            >
                              {owner.id === me.id ? "Trade" : "Offer"}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Live Bid Feed for Current Player */}
      <Card className="bg-slate-900/70">
        <CardContent className="p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400">
            <History className="h-4 w-4 text-sky-400" />
            Live Lot Bid Ticker
          </div>
          {currentLotBids.length === 0 ? (
            <p className="text-xs text-slate-500">
              Waiting for the opening paddle raise...
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {currentLotBids.map((b, idx) => (
                <div
                  key={b.id}
                  className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs ${
                    idx === 0
                      ? "border-amber-400/50 bg-amber-400/15 text-white font-bold"
                      : "border-white/10 bg-slate-950/60 text-slate-300"
                  }`}
                >
                  <FranchiseBadge code={b.franchiseCode} size="xs" />
                  <span>{b.franchiseCode}</span>
                  <span className="text-amber-300 font-bold">
                    {formatCurrencyLakhs(b.amountLakhs)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Mobile One-Thumb Sticky Bottom Bid Bar */}
      {me.role === "player" && currentLot && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-white/15 bg-slate-950/95 px-3 py-2.5 backdrop-blur-lg lg:hidden">
          <div className="mx-auto max-w-xl space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-slate-300">
              <span>
                Purse:{" "}
                <strong className="text-amber-400">
                  {formatCurrencyLakhs(me.purseRemainingLakhs)}
                </strong>
              </span>
              <span>
                Clock:{" "}
                <strong
                  className={timerUrgent ? "text-rose-400" : "text-white"}
                >
                  {remainingSec}s
                </strong>
              </span>
              <span>
                Slots: <strong>{remainingSlots}</strong>
              </span>
            </div>
            <div className="grid grid-cols-4 gap-2">
              <Button
                size="lg"
                disabled={Boolean(bidDisabledReason) || biddingBusy}
                onClick={handleBidClick}
                className="col-span-3 h-12 text-base font-black gap-2"
                style={
                  !bidDisabledReason
                    ? { background: theme.buttonGradient, color: "#0B1220" }
                    : undefined
                }
              >
                <Gavel className="h-5 w-5" />
                {bidDisabledReason
                  ? bidDisabledReason
                  : `BID ${formatCurrencyLakhs(nextValidBidLakhs)}`}
              </Button>
              <Button
                size="lg"
                variant="outline"
                disabled={
                  biddingBusy ||
                  snapshot.auction.lotStatus !== "bidding" ||
                  snapshot.auction.highestBidderMemberId === me.id
                }
                onClick={handlePassClick}
                className="h-12 text-xs font-bold"
              >
                PASS
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
