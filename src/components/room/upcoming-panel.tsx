"use client";

import { useMemo, useState } from "react";
import { Layers, Plane, Search } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { FranchiseBadge } from "@/components/franchise-badge";
import { formatCurrencyLakhs } from "@/lib/format";
import type { PlayerRole, PublicRoomSnapshot } from "@/types/auction";

interface UpcomingPanelProps {
  snapshot: PublicRoomSnapshot;
}

export function UpcomingPanel({ snapshot }: UpcomingPanelProps) {
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"ALL" | PlayerRole>("ALL");
  const [selectedSetNo, setSelectedSetNo] = useState<number | "ALL">("ALL");

  const playersMap = useMemo(
    () => new Map(snapshot.players.map((p) => [p.id, p])),
    [snapshot.players]
  );

  const setsSummary = useMemo(() => {
    const map = new Map<
      number,
      { setNo: number; label: string; total: number; pending: number }
    >();
    for (const lot of snapshot.lots) {
      const sNo = lot.setNo ?? 0;
      const entry = map.get(sNo) ?? {
        setNo: sNo,
        label: lot.setLabel ?? (sNo === 0 ? "Main Pool" : `Set ${sNo}`),
        total: 0,
        pending: 0,
      };
      entry.total += 1;
      if (lot.status === "pending" || lot.status === "active") {
        entry.pending += 1;
      }
      map.set(sNo, entry);
    }
    return Array.from(map.values()).sort((a, b) => a.setNo - b.setNo);
  }, [snapshot.lots]);

  const currentSetNo =
    snapshot.lots[snapshot.auction.currentLotIndex]?.setNo ?? null;

  const filteredLots = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.lots.filter((lot) => {
      if (selectedSetNo !== "ALL" && (lot.setNo ?? 0) !== selectedSetNo) {
        return false;
      }
      const p = playersMap.get(lot.playerId);
      if (!p) return false;
      if (roleFilter !== "ALL" && p.role !== roleFilter) return false;
      if (
        q &&
        !p.name.toLowerCase().includes(q) &&
        !p.country.toLowerCase().includes(q) &&
        !(lot.setCode ?? "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [snapshot.lots, playersMap, selectedSetNo, roleFilter, search]);

  return (
    <div className="space-y-4">
      <Card className="bg-slate-900/80 border-white/10">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2">
              <Layers className="h-5 w-5 text-amber-400" />
              Upcoming Sets & Auction Pool ({snapshot.lots.length} Players)
            </CardTitle>
            <Badge variant="gold">
              {snapshot.lots.filter((l) => l.status === "pending").length} Pending
            </Badge>
          </div>
          <p className="text-xs text-slate-400">
            Sets run strictly by Base Price (₹2 Cr → ₹1.5 Cr → ₹1.25 Cr → ₹1 Cr → ₹75 L → ₹50 L → ₹40 L → ₹30 L). Within the active set, players come out randomly without ever leaving the set.
          </p>
        </CardHeader>

        <CardContent className="space-y-4">
          {/* Set Pills */}
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedSetNo("ALL")}
              className={`shrink-0 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer transition ${
                selectedSetNo === "ALL"
                  ? "border-amber-400 bg-amber-400 text-slate-950"
                  : "border-white/15 bg-slate-950/60 text-slate-300 hover:border-white/30"
              }`}
            >
              All Sets ({setsSummary.length})
            </button>
            {setsSummary.map((s) => {
              const active = selectedSetNo === s.setNo;
              const isLiveSet = currentSetNo === s.setNo;
              return (
                <button
                  key={s.setNo}
                  type="button"
                  onClick={() => setSelectedSetNo(s.setNo)}
                  className={`shrink-0 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer transition ${
                    active
                      ? "border-amber-400 bg-amber-400 text-slate-950"
                      : isLiveSet
                      ? "border-emerald-400/60 bg-emerald-500/15 text-emerald-200"
                      : s.pending === 0
                      ? "border-white/5 bg-slate-950/30 text-slate-500"
                      : "border-white/15 bg-slate-950/60 text-slate-300 hover:border-white/30"
                  }`}
                >
                  {s.label.replace(/^Set \d+ • /, `S${s.setNo} `)} ({s.pending}/{s.total})
                </button>
              );
            })}
          </div>

          {/* Search & Role Filters */}
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search player, country, or set code (e.g. BA1, FA1)..."
                className="pl-9 h-10 text-xs"
              />
            </div>
            <div className="flex gap-1.5">
              {(["ALL", "BAT", "WK", "AR", "BOWL"] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRoleFilter(r)}
                  className={`rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer ${
                    roleFilter === r
                      ? "border-amber-400 bg-amber-400/20 text-amber-200"
                      : "border-white/10 bg-slate-950/60 text-slate-400 hover:text-white"
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          {/* Players List */}
          <div className="grid gap-2.5 sm:grid-cols-2 max-h-[540px] overflow-y-auto pr-1">
            {filteredLots.slice(0, 120).map((lot) => {
              const p = playersMap.get(lot.playerId);
              if (!p) return null;
              const isLive = lot.status === "active";

              return (
                <div
                  key={lot.id}
                  className={`flex items-center justify-between rounded-xl border p-3 text-xs ${
                    isLive
                      ? "border-amber-400 bg-amber-400/15"
                      : lot.status === "sold"
                      ? "border-emerald-500/25 bg-emerald-950/20 opacity-80"
                      : lot.status === "unsold" || lot.status === "skipped"
                      ? "border-white/5 bg-slate-950/30 opacity-55"
                      : "border-white/10 bg-slate-950/65"
                  }`}
                >
                  <div className="min-w-0 pr-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {lot.setCode && (
                        <Badge variant="muted" className="px-1.5 py-0 text-[10px]">
                          S{lot.setNo} {lot.setCode}
                        </Badge>
                      )}
                      <Badge variant="default" className="px-1.5 py-0 text-[10px]">
                        {p.role}
                      </Badge>
                      {p.isOverseas && (
                        <Plane className="h-3 w-3 text-sky-400" />
                      )}
                      {isLive && (
                        <Badge variant="gold" className="px-1.5 py-0 text-[10px]">
                          LIVE NOW
                        </Badge>
                      )}
                    </div>
                    <div className="mt-1 font-bold text-white truncate text-sm">
                      {p.name}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {p.country} • Base {formatCurrencyLakhs(lot.basePriceLakhs)}
                    </div>
                  </div>

                  <div className="shrink-0 text-right">
                    {lot.status === "sold" && lot.soldToFranchise ? (
                      <div className="flex items-center gap-2">
                        <div>
                          <div className="font-black text-emerald-400">
                            {formatCurrencyLakhs(lot.soldPriceLakhs)}
                          </div>
                          <div className="text-[10px] text-slate-300">
                            SOLD {lot.soldToFranchise}
                          </div>
                        </div>
                        <FranchiseBadge code={lot.soldToFranchise} size="xs" />
                      </div>
                    ) : lot.status === "pending" ? (
                      <Badge variant="sky" className="text-[10px]">
                        UPCOMING
                      </Badge>
                    ) : lot.status === "active" ? (
                      <Badge variant="gold" className="text-[10px]">
                        ON BLOCK
                      </Badge>
                    ) : (
                      <Badge variant="rose" className="text-[10px]">
                        {lot.status.toUpperCase()}
                      </Badge>
                    )}
                  </div>
                </div>
              );
            })}
            {filteredLots.length > 120 && (
              <div className="sm:col-span-2 text-center py-2 text-xs text-slate-400">
                Showing first 120 matching players. Filter by Set or search to
                narrow further.
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
