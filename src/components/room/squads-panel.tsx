"use client";

import { useMemo, useState } from "react";
import { ArrowLeftRight, LayoutGrid, Plane, Search, Ticket, Users } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FranchiseBadge } from "@/components/franchise-badge";
import { FRANCHISE_MAP } from "@/lib/constants";
import { formatCurrencyLakhs } from "@/lib/format";
import type { FranchiseCode, PublicRoomSnapshot, RoomMember } from "@/types/auction";

interface SquadsPanelProps {
  snapshot: PublicRoomSnapshot;
  me: RoomMember;
  onOpenTradeModal?: (opts?: {
    targetFranchise?: FranchiseCode | null;
    requestPlayerId?: string | null;
    offerPlayerId?: string | null;
  }) => void;
}

export function SquadsPanel({
  snapshot,
  me,
  onOpenTradeModal,
}: SquadsPanelProps) {
  const playersMap = useMemo(
    () => new Map(snapshot.players.map((p) => [p.id, p])),
    [snapshot.players]
  );

  const owners = snapshot.members.filter(
    (m) => !m.isKicked && m.role === "player" && m.franchiseCode
  );

  const [viewMode, setViewMode] = useState<"all" | "single">("all");
  const [selectedMemberId, setSelectedMemberId] = useState<string>(
    me.role === "player" ? me.id : owners[0]?.id ?? ""
  );
  const [searchQuery, setSearchQuery] = useState("");

  const activeOwner =
    owners.find((o) => o.id === selectedMemberId) ?? owners[0];

  const cardLimit = snapshot.settings.tradeCardsPerTeam ?? 3;
  const canTradeNow =
    Boolean(onOpenTradeModal) &&
    me.role === "player" &&
    Boolean(me.franchiseCode) &&
    (snapshot.room.status === "in_progress" ||
      snapshot.room.status === "paused") &&
    cardLimit > 0;

  const myCardsLeft = Math.max(0, cardLimit - (me.tradeCardsUsed ?? 0));

  const lockedPlayerIds = useMemo(() => {
    const locked = new Set<string>();
    for (const t of snapshot.trades ?? []) {
      if (t.status === "open") {
        for (const pid of t.offerPlayerIds) locked.add(pid);
      }
    }
    return locked;
  }, [snapshot.trades]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  return (
    <div className="space-y-5">
      {/* Header Controls: View Toggle, Player Search & Trade Trigger */}
      <Card className="border-white/10 bg-slate-900/80">
        <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setViewMode("all")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition cursor-pointer ${
                viewMode === "all"
                  ? "bg-amber-400 text-slate-950 shadow"
                  : "bg-slate-950/60 text-slate-300 border border-white/10 hover:text-white"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              All Teams &amp; Prices
            </button>
            <button
              type="button"
              onClick={() => setViewMode("single")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition cursor-pointer ${
                viewMode === "single"
                  ? "bg-amber-400 text-slate-950 shadow"
                  : "bg-slate-950/60 text-slate-300 border border-white/10 hover:text-white"
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              Single Team Focus
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 flex-1 justify-end">
            <div className="relative min-w-[180px] max-w-xs flex-1 sm:flex-initial">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search player across teams..."
                className="h-9 pl-8 text-xs"
              />
            </div>

            {canTradeNow && (
              <Button
                type="button"
                size="sm"
                onClick={() => onOpenTradeModal?.()}
                disabled={myCardsLeft <= 0}
                className="gap-1.5"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
                Propose Trade ({myCardsLeft}/{cardLimit})
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* All Teams Side-by-Side Matrix with Prices */}
      {viewMode === "all" && (
        <div className="grid gap-4 md:grid-cols-2">
          {owners.map((owner) => {
            const teamSquad = snapshot.squads
              .filter((s) => s.memberId === owner.id)
              .filter((s) => {
                if (!normalizedQuery) return true;
                const p = playersMap.get(s.playerId);
                return (
                  p?.name.toLowerCase().includes(normalizedQuery) ||
                  p?.role.toLowerCase().includes(normalizedQuery)
                );
              });
            const allOwnerSquad = snapshot.squads.filter(
              (s) => s.memberId === owner.id
            );
            const spentLakhs = allOwnerSquad.reduce(
              (acc, s) => acc + s.purchasePriceLakhs,
              0
            );
            const overseasCount = allOwnerSquad.filter(
              (s) => playersMap.get(s.playerId)?.isOverseas
            ).length;
            const cardsLeft = Math.max(0, cardLimit - (owner.tradeCardsUsed ?? 0));

            return (
              <Card
                key={owner.id}
                className={
                  owner.id === me.id
                    ? "border-amber-400/40 bg-slate-900/85"
                    : "border-white/10 bg-slate-900/75"
                }
              >
                <CardHeader className="border-b border-white/10 pb-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <FranchiseBadge
                        code={owner.franchiseCode!}
                        size="sm"
                        showName
                      />
                      {owner.id === me.id && <Badge variant="gold">YOU</Badge>}
                    </div>
                    {canTradeNow &&
                      owner.id !== me.id &&
                      myCardsLeft > 0 &&
                      cardsLeft > 0 && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            onOpenTradeModal?.({
                              targetFranchise: owner.franchiseCode!,
                            })
                          }
                          className="h-7 px-2.5 text-[11px] gap-1 shrink-0"
                        >
                          <ArrowLeftRight className="h-3 w-3" />
                          Trade
                        </Button>
                      )}
                  </div>

                  <div className="grid grid-cols-4 gap-1.5 text-[11px]">
                    <div className="rounded-lg bg-slate-950/70 px-2 py-1.5">
                      <div className="text-[9px] text-slate-400">Purse Left</div>
                      <div className="font-black text-emerald-400">
                        {formatCurrencyLakhs(owner.purseRemainingLakhs)}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-950/70 px-2 py-1.5">
                      <div className="text-[9px] text-slate-400">Spent</div>
                      <div className="font-bold text-slate-200">
                        {formatCurrencyLakhs(spentLakhs)}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-950/70 px-2 py-1.5">
                      <div className="text-[9px] text-slate-400">Squad / OS</div>
                      <div className="font-bold text-white">
                        {allOwnerSquad.length}/{snapshot.settings.maxSquadSize} •{" "}
                        <span className="text-sky-300">{overseasCount}</span>
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-950/70 px-2 py-1.5">
                      <div className="text-[9px] text-slate-400">Trade Cards</div>
                      <div className="font-bold text-amber-300 inline-flex items-center gap-1">
                        <Ticket className="h-3 w-3" />
                        {cardsLeft}/{cardLimit}
                      </div>
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Owner: <strong className="text-slate-200">{owner.displayName}</strong>
                  </div>
                </CardHeader>

                <CardContent className="pt-3">
                  {teamSquad.length === 0 ? (
                    <p className="py-4 text-center text-xs text-slate-500">
                      {normalizedQuery
                        ? "No matching players in this squad."
                        : "No players in squad yet."}
                    </p>
                  ) : (
                    <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                      {teamSquad.map((item) => {
                        const p = playersMap.get(item.playerId);
                        if (!p) return null;
                        const inTrade = lockedPlayerIds.has(item.playerId);
                        return (
                          <div
                            key={item.id}
                            className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-slate-950/60 px-2.5 py-2 text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <Badge
                                  variant="muted"
                                  className="px-1.5 py-0 text-[9px]"
                                >
                                  {p.role}
                                </Badge>
                                <Badge
                                  variant={item.isRetained ? "sky" : "emerald"}
                                  className="px-1.5 py-0 text-[9px]"
                                >
                                  {item.isRetained ? "RETAINED" : "AUCTION"}
                                </Badge>
                                {p.isOverseas && (
                                  <Plane className="h-3 w-3 text-sky-400" />
                                )}
                                {inTrade && (
                                  <Badge
                                    variant="gold"
                                    className="px-1.5 py-0 text-[9px]"
                                  >
                                    IN 3m TRADE
                                  </Badge>
                                )}
                              </div>
                              <div className="mt-0.5 font-bold text-white truncate">
                                {p.name}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <span className="font-black text-amber-400">
                                {formatCurrencyLakhs(item.purchasePriceLakhs)}
                              </span>
                              {canTradeNow &&
                                myCardsLeft > 0 &&
                                !inTrade &&
                                (owner.id === me.id ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onOpenTradeModal?.({
                                        offerPlayerId: p.id,
                                      })
                                    }
                                    className="rounded-md border border-amber-400/40 bg-amber-400/10 px-1.5 py-0.5 text-[10px] font-bold text-amber-300 hover:bg-amber-400/20 cursor-pointer"
                                    title={`Pin ${p.name} for trade in chat`}
                                  >
                                    Trade
                                  </button>
                                ) : (
                                  cardsLeft > 0 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onOpenTradeModal?.({
                                          targetFranchise: owner.franchiseCode!,
                                          requestPlayerId: p.id,
                                        })
                                      }
                                      className="rounded-md border border-emerald-400/40 bg-emerald-400/10 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300 hover:bg-emerald-400/20 cursor-pointer"
                                      title={`Offer trade for ${p.name}`}
                                    >
                                      Offer
                                    </button>
                                  )
                                ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Single Team Focus View */}
      {viewMode === "single" && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {owners.map((owner) => {
              const teamSquad = snapshot.squads.filter(
                (s) => s.memberId === owner.id
              );
              const spentLakhs = teamSquad.reduce(
                (acc, s) => acc + s.purchasePriceLakhs,
                0
              );
              const overseasCount = teamSquad.filter(
                (s) => playersMap.get(s.playerId)?.isOverseas
              ).length;
              const cardsLeft = Math.max(
                0,
                cardLimit - (owner.tradeCardsUsed ?? 0)
              );

              const roleCounts = { BAT: 0, BOWL: 0, AR: 0, WK: 0 };
              for (const item of teamSquad) {
                const p = playersMap.get(item.playerId);
                if (p) roleCounts[p.role] += 1;
              }

              const isSelected = activeOwner?.id === owner.id;

              return (
                <button
                  key={owner.id}
                  type="button"
                  onClick={() => setSelectedMemberId(owner.id)}
                  className={`rounded-2xl border p-4 text-left transition cursor-pointer ${
                    isSelected
                      ? "border-amber-400 bg-amber-400/10 ring-1 ring-amber-400/35"
                      : "border-white/10 bg-slate-900/75 hover:border-white/25"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <FranchiseBadge
                      code={owner.franchiseCode!}
                      size="sm"
                      showName
                    />
                    <div className="flex items-center gap-1.5">
                      <Badge variant="muted" className="text-[10px] gap-1">
                        <Ticket className="h-2.5 w-2.5 text-amber-300" />
                        {cardsLeft}/{cardLimit}
                      </Badge>
                      {owner.id === me.id && <Badge variant="gold">YOU</Badge>}
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                    <div className="rounded-lg bg-slate-950/60 p-2">
                      <div className="text-[10px] text-slate-400">Remaining</div>
                      <div className="font-black text-emerald-400">
                        {formatCurrencyLakhs(owner.purseRemainingLakhs)}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-950/60 p-2">
                      <div className="text-[10px] text-slate-400">Spent</div>
                      <div className="font-bold text-slate-200">
                        {formatCurrencyLakhs(spentLakhs)}
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-950/60 p-2">
                      <div className="text-[10px] text-slate-400">Squad / OS</div>
                      <div className="font-bold text-white">
                        {teamSquad.length}/{snapshot.settings.maxSquadSize} •{" "}
                        <span className="text-sky-300">{overseasCount}</span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-400">
                    <span>Owner: {owner.displayName}</span>
                    <span>
                      BAT {roleCounts.BAT} • WK {roleCounts.WK} • AR{" "}
                      {roleCounts.AR} • BOWL {roleCounts.BOWL}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {activeOwner && (
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
                <div className="flex items-center gap-3">
                  <FranchiseBadge code={activeOwner.franchiseCode!} size="md" />
                  <div>
                    <CardTitle>
                      {FRANCHISE_MAP[activeOwner.franchiseCode!].name} Squad
                    </CardTitle>
                    <p className="text-xs text-slate-400">
                      Owner: {activeOwner.displayName} • Total Purse{" "}
                      {formatCurrencyLakhs(snapshot.settings.startingPurseLakhs)}{" "}
                      • Remaining{" "}
                      <strong className="text-emerald-400">
                        {formatCurrencyLakhs(activeOwner.purseRemainingLakhs)}
                      </strong>{" "}
                      • Trade Cards{" "}
                      <strong className="text-amber-300">
                        {Math.max(
                          0,
                          cardLimit - (activeOwner.tradeCardsUsed ?? 0)
                        )}
                        /{cardLimit}
                      </strong>
                    </p>
                  </div>
                </div>
                {canTradeNow &&
                  activeOwner.id !== me.id &&
                  myCardsLeft > 0 &&
                  cardLimit - (activeOwner.tradeCardsUsed ?? 0) > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() =>
                        onOpenTradeModal?.({
                          targetFranchise: activeOwner.franchiseCode!,
                        })
                      }
                      className="gap-1.5"
                    >
                      <ArrowLeftRight className="h-3.5 w-3.5" />
                      Propose Trade
                    </Button>
                  )}
              </CardHeader>

              <CardContent className="pt-4">
                {(() => {
                  const list = snapshot.squads
                    .filter((s) => s.memberId === activeOwner.id)
                    .filter((s) => {
                      if (!normalizedQuery) return true;
                      const p = playersMap.get(s.playerId);
                      return p?.name.toLowerCase().includes(normalizedQuery);
                    });
                  if (list.length === 0) {
                    return (
                      <p className="py-6 text-center text-sm text-slate-400">
                        {normalizedQuery
                          ? "No matching players in this squad."
                          : "No players purchased yet."}
                      </p>
                    );
                  }
                  return (
                    <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                      {list.map((item) => {
                        const p = playersMap.get(item.playerId);
                        if (!p) return null;
                        const inTrade = lockedPlayerIds.has(item.playerId);
                        return (
                          <div
                            key={item.id}
                            className="flex items-center justify-between rounded-xl border border-white/10 bg-slate-950/60 p-3"
                          >
                            <div className="min-w-0 pr-2">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <Badge variant="muted" className="text-[10px]">
                                  {p.role}
                                </Badge>
                                <Badge
                                  variant={item.isRetained ? "sky" : "emerald"}
                                  className="text-[10px]"
                                >
                                  {item.isRetained ? "RETAINED" : "AUCTION"}
                                </Badge>
                                {p.isOverseas && (
                                  <Plane className="h-3.5 w-3.5 text-sky-400" />
                                )}
                                {inTrade && (
                                  <Badge variant="gold" className="text-[10px]">
                                    IN 3m TRADE
                                  </Badge>
                                )}
                              </div>
                              <div className="mt-1 font-bold text-white truncate">
                                {p.name}
                              </div>
                              <div className="text-[11px] text-slate-400">
                                {p.country}
                              </div>
                            </div>
                            <div className="text-right shrink-0 space-y-1">
                              <div className="text-sm font-black text-amber-400">
                                {formatCurrencyLakhs(item.purchasePriceLakhs)}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
