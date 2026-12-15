"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  CheckCircle2,
  Clock,
  History,
  Plus,
  Ticket,
  X,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { FranchiseBadge } from "@/components/franchise-badge";
import { formatCurrencyLakhs } from "@/lib/format";
import type {
  Player,
  PublicRoomSnapshot,
  RoomMember,
  TradeProposal,
  TradeStatus,
} from "@/types/auction";

interface TradeDeskDrawerProps {
  open: boolean;
  onClose: () => void;
  snapshot: PublicRoomSnapshot;
  me: RoomMember;
  onOpenTradeModal: () => void;
  onRespondTrade: (payload: {
    action: "respond";
    tradeId: string;
    decision: "accept" | "decline" | "cancel";
  }) => Promise<void>;
}

function getStatusBadge(status: TradeStatus): {
  label: string;
  variant: "emerald" | "rose" | "gold" | "default";
} {
  switch (status) {
    case "accepted":
      return { label: "Accepted", variant: "emerald" };
    case "declined":
      return { label: "Declined", variant: "rose" };
    case "cancelled":
      return { label: "Cancelled", variant: "default" };
    case "expired":
      return { label: "Expired", variant: "gold" };
    default:
      return { label: "Live", variant: "gold" };
  }
}

export function TradeDeskDrawer({
  open,
  onClose,
  snapshot,
  me,
  onOpenTradeModal,
  onRespondTrade,
}: TradeDeskDrawerProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const clockOffsetRef = useRef(0);

  useEffect(() => {
    const srv = new Date(snapshot.serverNow).getTime();
    if (!Number.isNaN(srv)) {
      clockOffsetRef.current = srv - Date.now();
      setNowMs(Date.now() + clockOffsetRef.current);
    }
  }, [snapshot.serverNow]);

  const allTrades = useMemo(() => snapshot.trades ?? [], [snapshot.trades]);
  const openTrades = useMemo(
    () => allTrades.filter((t) => t.status === "open"),
    [allTrades]
  );
  const pastTrades = useMemo(
    () =>
      allTrades
        .filter((t) => t.status !== "open")
        .sort((a, b) => {
          const ta = new Date(a.resolvedAt ?? a.createdAt).getTime();
          const tb = new Date(b.resolvedAt ?? b.createdAt).getTime();
          return tb - ta;
        }),
    [allTrades]
  );

  useEffect(() => {
    if (!open || openTrades.length === 0) return;
    const id = setInterval(() => {
      setNowMs(Date.now() + clockOffsetRef.current);
    }, 1000);
    return () => clearInterval(id);
  }, [open, openTrades.length]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const playersMap = useMemo(
    () => new Map<string, Player>(snapshot.players.map((p) => [p.id, p])),
    [snapshot.players]
  );

  const squadPriceMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of snapshot.squads) map.set(s.playerId, s.purchasePriceLakhs);
    return map;
  }, [snapshot.squads]);

  if (!open) return null;

  const cardLimit = snapshot.settings.tradeCardsPerTeam ?? 3;
  const myCardsLeft = Math.max(0, cardLimit - (me.tradeCardsUsed ?? 0));
  const tradingWindowOpen =
    snapshot.room.status === "in_progress" ||
    snapshot.room.status === "paused";
  const canPropose =
    me.role === "player" &&
    Boolean(me.franchiseCode) &&
    tradingWindowOpen &&
    cardLimit > 0;

  const formatCountdown = (expiresAt: string) => {
    const remainingSec = Math.max(
      0,
      Math.ceil((new Date(expiresAt).getTime() - nowMs) / 1000)
    );
    const m = Math.floor(remainingSec / 60);
    const s = remainingSec % 60;
    return {
      remainingSec,
      label: `${m}:${String(s).padStart(2, "0")}`,
    };
  };

  const handleDecision = async (
    trade: TradeProposal,
    decision: "accept" | "decline" | "cancel"
  ) => {
    if (busyId) return;
    setBusyId(trade.id);
    setError(null);
    try {
      await onRespondTrade({
        action: "respond",
        tradeId: trade.id,
        decision,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Trade response failed.");
    } finally {
      setBusyId(null);
    }
  };

  const renderSideList = (playerIds: string[], cashLakhs: number, cashClass: string) => (
    <div className="mt-1 space-y-0.5 text-slate-100 font-semibold">
      {playerIds.length === 0 && cashLakhs === 0 && (
        <div className="text-slate-500 font-normal italic">Nothing</div>
      )}
      {playerIds.map((pid) => {
        const p = playersMap.get(pid);
        const price = squadPriceMap.get(pid);
        return (
          <div key={pid} className="truncate">
            {p?.name ?? pid}
            {price !== undefined && (
              <span className="text-amber-300 font-normal">
                {" "}
                ({formatCurrencyLakhs(price)})
              </span>
            )}
          </div>
        );
      })}
      {cashLakhs > 0 && (
        <div className={cashClass}>+ {formatCurrencyLakhs(cashLakhs)}</div>
      )}
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/70 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="flex h-full w-full max-w-md flex-col border-l border-white/15 bg-slate-950 shadow-2xl">
        {/* Drawer Header */}
        <div className="flex items-center justify-between gap-3 border-b border-white/10 bg-slate-900/90 px-4 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-400/15 text-amber-400">
              <ArrowLeftRight className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-black text-white sm:text-base">
                  Trade Desk
                </h2>
                {openTrades.length > 0 && (
                  <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-black text-slate-950">
                    {openTrades.length} LIVE
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400 flex items-center gap-1.5 truncate">
                {me.role === "player" && me.franchiseCode ? (
                  <>
                    <span className="font-bold text-slate-200">
                      {me.franchiseCode}
                    </span>
                    <span>•</span>
                    <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
                      <Ticket className="h-3 w-3" />
                      {myCardsLeft}/{cardLimit} Trade Cards left
                    </span>
                  </>
                ) : (
                  <span>Live 3-minute franchise trade offers</span>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {canPropose && (
              <Button
                type="button"
                size="sm"
                onClick={onOpenTradeModal}
                disabled={myCardsLeft <= 0}
                className="h-8 gap-1 px-2.5 text-xs font-black"
                title={
                  myCardsLeft <= 0
                    ? "No free Trade Cards remaining"
                    : "Propose a 3-minute trade offer"
                }
              >
                <Plus className="h-3.5 w-3.5" />
                Propose
              </Button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
              aria-label="Close Trade Desk"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-200">
              {error}
            </div>
          )}

          {/* Live Offers Section */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between text-[11px] font-black uppercase tracking-wider text-amber-300">
              <span className="flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5" />
                Active 3-Minute Offers ({openTrades.length})
              </span>
              {!tradingWindowOpen && (
                <span className="text-[10px] font-semibold text-slate-400 normal-case">
                  Trading open during live/paused auction
                </span>
              )}
            </div>

            {openTrades.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/15 bg-slate-900/50 p-5 text-center space-y-2.5">
                <ArrowLeftRight className="h-7 w-7 text-slate-500 mx-auto" />
                <div className="space-y-1">
                  <p className="text-xs font-bold text-slate-200">
                    No active trade offers right now
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Franchises can propose 3-minute player + purse swaps using a
                    Trade Card while the auction is live or paused.
                  </p>
                </div>
                {canPropose && myCardsLeft > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={onOpenTradeModal}
                    className="gap-1.5 text-xs"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Post Trade Offer
                  </Button>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {openTrades.map((trade) => {
                  const { remainingSec, label } = formatCountdown(trade.expiresAt);
                  const isProposer = me.id === trade.proposerMemberId;
                  const isTargetedToMe =
                    Boolean(me.franchiseCode) &&
                    trade.targetFranchise === me.franchiseCode;
                  const isTargetOrOpen =
                    me.role === "player" &&
                    Boolean(me.franchiseCode) &&
                    !isProposer &&
                    (!trade.targetFranchise ||
                      trade.targetFranchise === me.franchiseCode);

                  return (
                    <div
                      key={trade.id}
                      className={`rounded-2xl border p-3 text-xs space-y-2.5 shadow-lg ${
                        isTargetedToMe
                          ? "border-emerald-400/50 bg-emerald-950/20"
                          : isTargetOrOpen
                          ? "border-amber-400/40 bg-amber-950/15"
                          : "border-white/15 bg-slate-900/80"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                          <FranchiseBadge code={trade.proposerFranchise} size="xs" />
                          <span className="font-black text-white">
                            {trade.proposerFranchise}
                          </span>
                          <span className="text-slate-400">→</span>
                          <Badge
                            variant={trade.targetFranchise ? "sky" : "gold"}
                            className="px-1.5 py-0 text-[10px]"
                          >
                            {trade.targetFranchise ?? "ANY TEAM"}
                          </Badge>
                          {isTargetedToMe && (
                            <Badge
                              variant="emerald"
                              className="px-1.5 py-0 text-[10px]"
                            >
                              FOR YOU
                            </Badge>
                          )}
                          {isProposer && (
                            <Badge
                              variant="default"
                              className="px-1.5 py-0 text-[10px]"
                            >
                              YOUR OFFER
                            </Badge>
                          )}
                        </div>
                        <span
                          className={`inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[11px] font-black ${
                            remainingSec <= 30
                              ? "bg-rose-500/25 text-rose-300"
                              : "bg-amber-400/20 text-amber-300"
                          }`}
                        >
                          <Clock className="h-3 w-3" />
                          {label}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-[11px]">
                        <div className="rounded-xl bg-slate-950/80 p-2 border border-white/10">
                          <div className="text-[9px] font-bold uppercase text-amber-300">
                            {trade.proposerFranchise} Gives
                          </div>
                          {renderSideList(
                            trade.offerPlayerIds,
                            trade.offerCashLakhs,
                            "text-emerald-400 font-black"
                          )}
                        </div>

                        <div className="rounded-xl bg-slate-950/80 p-2 border border-white/10">
                          <div className="text-[9px] font-bold uppercase text-emerald-300">
                            {trade.proposerFranchise} Wants
                          </div>
                          {renderSideList(
                            trade.requestPlayerIds,
                            trade.requestCashLakhs,
                            "text-amber-300 font-black"
                          )}
                        </div>
                      </div>

                      {trade.note && (
                        <p className="text-[11px] italic text-slate-300">
                          &ldquo;{trade.note}&rdquo;
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {isTargetOrOpen && tradingWindowOpen && (
                          <Button
                            type="button"
                            size="sm"
                            disabled={busyId === trade.id || myCardsLeft <= 0}
                            onClick={() => handleDecision(trade, "accept")}
                            className="h-8 px-3 text-xs font-black bg-emerald-500 text-slate-950 hover:bg-emerald-400 flex-1"
                          >
                            {busyId === trade.id
                              ? "Processing..."
                              : myCardsLeft <= 0
                              ? "0 Trade Cards Left"
                              : "Accept Trade (1 Card)"}
                          </Button>
                        )}
                        {isTargetOrOpen && trade.targetFranchise && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busyId === trade.id}
                            onClick={() => handleDecision(trade, "decline")}
                            className="h-8 px-2.5 text-xs"
                          >
                            Decline
                          </Button>
                        )}
                        {(isProposer || me.isHost) && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busyId === trade.id}
                            onClick={() => handleDecision(trade, "cancel")}
                            className="h-8 px-2.5 text-xs text-rose-300 border-rose-500/30 hover:bg-rose-500/15"
                          >
                            Cancel &amp; Return
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Past Trades Section */}
          {pastTrades.length > 0 && (
            <section className="space-y-2.5 pt-2 border-t border-white/10">
              <div className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-slate-400">
                <History className="h-3.5 w-3.5" />
                Recent Trade Log ({pastTrades.length})
              </div>

              <div className="space-y-2">
                {pastTrades.slice(0, 15).map((trade) => {
                  const statusMeta = getStatusBadge(trade.status);
                  const counterparty =
                    trade.acceptedByFranchise ?? trade.targetFranchise ?? "ANY TEAM";

                  return (
                    <div
                      key={trade.id}
                      className="rounded-xl border border-white/10 bg-slate-900/50 p-2.5 text-[11px] space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 font-bold text-slate-200">
                          {trade.status === "accepted" ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                          )}
                          <span>{trade.proposerFranchise}</span>
                          <span className="text-slate-500">
                            {trade.status === "accepted" ? "⇄" : "→"}
                          </span>
                          <span>{counterparty}</span>
                        </div>
                        <Badge
                          variant={statusMeta.variant}
                          className="px-1.5 py-0 text-[9px]"
                        >
                          {statusMeta.label}
                        </Badge>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-[10px] text-slate-300">
                        <div className="truncate">
                          <span className="text-slate-500">Gave: </span>
                          {[
                            ...trade.offerPlayerIds.map(
                              (pid) => playersMap.get(pid)?.name ?? pid
                            ),
                            ...(trade.offerCashLakhs > 0
                              ? [formatCurrencyLakhs(trade.offerCashLakhs)]
                              : []),
                          ].join(", ") || "—"}
                        </div>
                        <div className="truncate">
                          <span className="text-slate-500">Wanted: </span>
                          {[
                            ...trade.requestPlayerIds.map(
                              (pid) => playersMap.get(pid)?.name ?? pid
                            ),
                            ...(trade.requestCashLakhs > 0
                              ? [formatCurrencyLakhs(trade.requestCashLakhs)]
                              : []),
                          ].join(", ") || "—"}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </aside>
    </div>
  );
}
