"use client";

import { useMemo, useState } from "react";
import { ArrowLeftRight, Clock, Plane, Ticket, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { FranchiseBadge } from "@/components/franchise-badge";
import { formatCurrencyLakhs } from "@/lib/format";
import type {
  FranchiseCode,
  Player,
  PublicRoomSnapshot,
  RoomMember,
} from "@/types/auction";

interface TradeComposerModalProps {
  snapshot: PublicRoomSnapshot;
  me: RoomMember;
  initialTargetFranchise?: FranchiseCode | null;
  initialRequestPlayerId?: string | null;
  initialOfferPlayerId?: string | null;
  onClose: () => void;
  onProposeTrade: (payload: {
    action: "propose";
    targetFranchise: FranchiseCode | null;
    offerPlayerIds: string[];
    offerCashLakhs: number;
    requestPlayerIds: string[];
    requestCashLakhs: number;
    note?: string | null;
  }) => Promise<void>;
}

const CASH_CHIPS_LAKHS = [50, 100, 200, 500];

export function TradeComposerModal({
  snapshot,
  me,
  initialTargetFranchise = null,
  initialRequestPlayerId = null,
  initialOfferPlayerId = null,
  onClose,
  onProposeTrade,
}: TradeComposerModalProps) {
  const playersMap = useMemo(
    () => new Map<string, Player>(snapshot.players.map((p) => [p.id, p])),
    [snapshot.players]
  );

  const otherOwners = useMemo(
    () =>
      snapshot.members.filter(
        (m) =>
          !m.isKicked &&
          m.role === "player" &&
          m.franchiseCode &&
          m.id !== me.id
      ),
    [snapshot.members, me.id]
  );

  const [targetFranchise, setTargetFranchise] = useState<FranchiseCode | null>(
    initialTargetFranchise
  );
  const [offerPlayerIds, setOfferPlayerIds] = useState<string[]>(
    initialOfferPlayerId ? [initialOfferPlayerId] : []
  );
  const [offerCashLakhs, setOfferCashLakhs] = useState<number>(0);
  const [requestPlayerIds, setRequestPlayerIds] = useState<string[]>(
    initialRequestPlayerId ? [initialRequestPlayerId] : []
  );
  const [requestCashLakhs, setRequestCashLakhs] = useState<number>(0);
  const [note, setNote] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cardLimit = snapshot.settings.tradeCardsPerTeam ?? 3;
  const cardsUsed = me.tradeCardsUsed ?? 0;
  const cardsRemaining = Math.max(0, cardLimit - cardsUsed);
  const activeOpenByMe = (snapshot.trades ?? []).filter(
    (t) => t.status === "open" && t.proposerMemberId === me.id
  );
  const lockedMyPlayerIds = new Set(
    activeOpenByMe.flatMap((t) => t.offerPlayerIds)
  );
  const reservedCashLakhs = activeOpenByMe.reduce(
    (sum, t) => sum + (t.offerCashLakhs ?? 0),
    0
  );
  const activeBidHold =
    snapshot.auction.lotStatus === "bidding" &&
    snapshot.auction.highestBidderMemberId === me.id
      ? snapshot.auction.currentBidLakhs
      : 0;
  const availableCashLakhs = Math.max(
    0,
    me.purseRemainingLakhs - reservedCashLakhs - activeBidHold
  );

  const mySquad = snapshot.squads.filter((s) => s.memberId === me.id);
  const targetOwner = targetFranchise
    ? otherOwners.find((o) => o.franchiseCode === targetFranchise) ?? null
    : null;
  const targetSquad = targetOwner
    ? snapshot.squads.filter((s) => s.memberId === targetOwner.id)
    : [];

  const toggleOfferPlayer = (pid: string) => {
    setOfferPlayerIds((prev) =>
      prev.includes(pid) ? prev.filter((id) => id !== pid) : [...prev, pid]
    );
  };

  const toggleRequestPlayer = (pid: string) => {
    setRequestPlayerIds((prev) =>
      prev.includes(pid) ? prev.filter((id) => id !== pid) : [...prev, pid]
    );
  };

  const handleSelectTarget = (code: FranchiseCode | null) => {
    setTargetFranchise(code);
    if (!code) {
      setRequestPlayerIds([]);
    } else {
      const owner = otherOwners.find((o) => o.franchiseCode === code);
      const validIds = new Set(
        owner
          ? snapshot.squads
              .filter((s) => s.memberId === owner.id)
              .map((s) => s.playerId)
          : []
      );
      setRequestPlayerIds((prev) => prev.filter((id) => validIds.has(id)));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (cardsRemaining - activeOpenByMe.length <= 0) {
      setError("You have no free Trade Cards remaining right now.");
      return;
    }
    if (offerPlayerIds.length === 0 && offerCashLakhs <= 0) {
      setError("Select at least one player to offer or enter cash offered.");
      return;
    }
    if (requestPlayerIds.length === 0 && requestCashLakhs <= 0) {
      setError("Enter an asking cash price or select player(s) to receive.");
      return;
    }
    if (offerCashLakhs > availableCashLakhs) {
      setError(
        `Offer cash exceeds available free purse (${formatCurrencyLakhs(availableCashLakhs)}).`
      );
      return;
    }

    setSubmitting(true);
    try {
      await onProposeTrade({
        action: "propose",
        targetFranchise,
        offerPlayerIds,
        offerCashLakhs,
        requestPlayerIds,
        requestCashLakhs,
        note: note.trim() || null,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not post trade.");
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-2xl border border-amber-400/30 bg-slate-950 shadow-2xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3.5 bg-slate-900/90">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-400/15 text-amber-400">
              <ArrowLeftRight className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-black text-white sm:text-base">
                Pin Trade Offer in Live Chat
              </h3>
              <p className="text-[11px] text-slate-400 flex items-center gap-2">
                <span className="inline-flex items-center gap-1 text-amber-300 font-semibold">
                  <Clock className="h-3 w-3" /> Stays pinned 3:00
                </span>
                <span>•</span>
                <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
                  <Ticket className="h-3 w-3" /> {cardsRemaining}/{cardLimit}{" "}
                  Trade Cards left
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto p-4 space-y-5 text-xs"
        >
          {/* Target Franchise */}
          <div>
            <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-300">
              Who can accept this pinned trade?
            </label>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => handleSelectTarget(null)}
                className={`rounded-xl border px-3 py-2 text-xs font-bold transition cursor-pointer ${
                  targetFranchise === null
                    ? "border-amber-400 bg-amber-400 text-slate-950"
                    : "border-white/15 bg-slate-900 text-slate-300 hover:border-white/30"
                }`}
              >
                Any Team (Open in Chat)
              </button>
              {otherOwners.map((owner) => (
                <button
                  key={owner.id}
                  type="button"
                  onClick={() => handleSelectTarget(owner.franchiseCode!)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                    targetFranchise === owner.franchiseCode
                      ? "border-emerald-400 bg-emerald-400/20 text-white"
                      : "border-white/15 bg-slate-900 text-slate-300 hover:border-white/30"
                  }`}
                >
                  <FranchiseBadge code={owner.franchiseCode!} size="xs" />
                  <span>{owner.franchiseCode}</span>
                </button>
              ))}
            </div>
          </div>

          {/* What YOU Give */}
          <div className="rounded-xl border border-white/10 bg-slate-900/60 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-black uppercase tracking-wider text-amber-300">
                1. You Give ({me.franchiseCode})
              </span>
              <span className="text-[11px] text-slate-400">
                Free Purse:{" "}
                <strong className="text-emerald-400">
                  {formatCurrencyLakhs(availableCashLakhs)}
                </strong>
              </span>
            </div>

            {mySquad.length === 0 ? (
              <p className="text-slate-400 py-2">
                No players in your squad yet — you can still offer purse cash
                for another team&apos;s player.
              </p>
            ) : (
              <div className="grid gap-1.5 sm:grid-cols-2 max-h-44 overflow-y-auto pr-1">
                {mySquad.map((item) => {
                  const p = playersMap.get(item.playerId);
                  if (!p) return null;
                  const locked = lockedMyPlayerIds.has(item.playerId);
                  const selected = offerPlayerIds.includes(item.playerId);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={locked}
                      onClick={() => toggleOfferPlayer(item.playerId)}
                      className={`flex items-center justify-between rounded-lg border p-2 text-left transition ${
                        locked
                          ? "border-amber-500/30 bg-amber-500/10 opacity-60 cursor-not-allowed"
                          : selected
                          ? "border-amber-400 bg-amber-400/20 text-white cursor-pointer"
                          : "border-white/10 bg-slate-950/60 text-slate-200 hover:border-white/25 cursor-pointer"
                      }`}
                    >
                      <div className="min-w-0 pr-2">
                        <div className="flex items-center gap-1">
                          <Badge variant="muted" className="px-1 py-0 text-[9px]">
                            {p.role}
                          </Badge>
                          <Badge
                            variant={item.isRetained ? "sky" : "emerald"}
                            className="px-1 py-0 text-[9px]"
                          >
                            {item.isRetained ? "RET" : "AUC"}
                          </Badge>
                          {p.isOverseas && (
                            <Plane className="h-3 w-3 text-sky-400" />
                          )}
                        </div>
                        <div className="mt-0.5 font-bold truncate">{p.name}</div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-black text-amber-300">
                          {formatCurrencyLakhs(item.purchasePriceLakhs)}
                        </div>
                        {locked && (
                          <div className="text-[9px] font-bold text-amber-400">
                            IN 3m TRADE
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Extra Cash Offered */}
            <div className="pt-2 border-t border-white/10 flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-slate-300">
                + Cash Offered (Lakhs):
              </span>
              <Input
                type="number"
                min={0}
                max={availableCashLakhs}
                step={25}
                value={offerCashLakhs}
                onChange={(e) =>
                  setOfferCashLakhs(Math.max(0, Number(e.target.value) || 0))
                }
                className="h-8 w-28 text-xs"
              />
              <span className="font-bold text-emerald-400">
                {formatCurrencyLakhs(offerCashLakhs)}
              </span>
              <div className="flex flex-wrap gap-1 ml-auto">
                {CASH_CHIPS_LAKHS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() =>
                      setOfferCashLakhs((prev) =>
                        Math.min(availableCashLakhs, prev + chip)
                      )
                    }
                    className="rounded-md border border-white/15 bg-slate-950 px-2 py-1 text-[10px] font-bold text-slate-200 hover:border-amber-400 cursor-pointer"
                  >
                    +{formatCurrencyLakhs(chip)}
                  </button>
                ))}
                {offerCashLakhs > 0 && (
                  <button
                    type="button"
                    onClick={() => setOfferCashLakhs(0)}
                    className="rounded-md border border-white/10 px-2 py-1 text-[10px] text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* What YOU Ask For */}
          <div className="rounded-xl border border-white/10 bg-slate-900/60 p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-black uppercase tracking-wider text-emerald-300">
                2. You Ask For{" "}
                {targetFranchise ? `(from ${targetFranchise})` : "(Any Team)"}
              </span>
            </div>

            {targetFranchise && (
              <>
                {targetSquad.length === 0 ? (
                  <p className="text-slate-400">
                    {targetFranchise} has no players in their squad yet — you can
                    request purse cash instead.
                  </p>
                ) : (
                  <div className="grid gap-1.5 sm:grid-cols-2 max-h-44 overflow-y-auto pr-1">
                    {targetSquad.map((item) => {
                      const p = playersMap.get(item.playerId);
                      if (!p) return null;
                      const selected = requestPlayerIds.includes(item.playerId);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => toggleRequestPlayer(item.playerId)}
                          className={`flex items-center justify-between rounded-lg border p-2 text-left transition cursor-pointer ${
                            selected
                              ? "border-emerald-400 bg-emerald-400/20 text-white"
                              : "border-white/10 bg-slate-950/60 text-slate-200 hover:border-white/25"
                          }`}
                        >
                          <div className="min-w-0 pr-2">
                            <div className="flex items-center gap-1">
                              <Badge
                                variant="muted"
                                className="px-1 py-0 text-[9px]"
                              >
                                {p.role}
                              </Badge>
                              <Badge
                                variant={item.isRetained ? "sky" : "emerald"}
                                className="px-1 py-0 text-[9px]"
                              >
                                {item.isRetained ? "RET" : "AUC"}
                              </Badge>
                              {p.isOverseas && (
                                <Plane className="h-3 w-3 text-sky-400" />
                              )}
                            </div>
                            <div className="mt-0.5 font-bold truncate">
                              {p.name}
                            </div>
                          </div>
                          <div className="font-black text-amber-300 shrink-0">
                            {formatCurrencyLakhs(item.purchasePriceLakhs)}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-slate-300">
                + Asking Cash (Lakhs):
              </span>
              <Input
                type="number"
                min={0}
                max={50000}
                step={25}
                value={requestCashLakhs}
                onChange={(e) =>
                  setRequestCashLakhs(Math.max(0, Number(e.target.value) || 0))
                }
                className="h-8 w-28 text-xs"
              />
              <span className="font-bold text-amber-300">
                {formatCurrencyLakhs(requestCashLakhs)}
              </span>
              <div className="flex flex-wrap gap-1 ml-auto">
                {CASH_CHIPS_LAKHS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => setRequestCashLakhs((prev) => prev + chip)}
                    className="rounded-md border border-white/15 bg-slate-950 px-2 py-1 text-[10px] font-bold text-slate-200 hover:border-emerald-400 cursor-pointer"
                  >
                    +{formatCurrencyLakhs(chip)}
                  </button>
                ))}
                {requestCashLakhs > 0 && (
                  <button
                    type="button"
                    onClick={() => setRequestCashLakhs(0)}
                    className="rounded-md border border-white/10 px-2 py-1 text-[10px] text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-400">
              Trade Pitch / Note (Optional)
            </label>
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={120}
              placeholder="e.g. Need overseas fast bowler — instant deal!"
              className="h-9 text-xs"
            />
          </div>

          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-200">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={submitting}
              className="gap-1.5"
            >
              <ArrowLeftRight className="h-4 w-4" />
              {submitting ? "Pinning in Chat..." : "Post & Pin for 3 Minutes"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
