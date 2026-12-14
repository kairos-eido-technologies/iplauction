"use client";

import { useMemo, useState } from "react";
import { RotateCcw } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FranchiseBadge } from "@/components/franchise-badge";
import { formatCurrencyLakhs } from "@/lib/format";
import type { PublicRoomSnapshot, RoomMember } from "@/types/auction";

interface HistoryPanelProps {
  snapshot: PublicRoomSnapshot;
  me: RoomMember;
  onHostAction: (payload: Record<string, unknown>) => Promise<void>;
}

export function HistoryPanel({
  snapshot,
  me,
  onHostAction,
}: HistoryPanelProps) {
  const [filter, setFilter] = useState<"all" | "sold" | "unsold" | "events">(
    "all"
  );
  const [busyId, setBusyId] = useState<string | null>(null);

  const playersMap = useMemo(
    () => new Map(snapshot.players.map((p) => [p.id, p])),
    [snapshot.players]
  );

  const soldLots = snapshot.lots.filter((l) => l.status === "sold");
  const unsoldLots = snapshot.lots.filter(
    (l) => l.status === "unsold" || l.status === "skipped"
  );

  const displayedLots =
    filter === "sold"
      ? soldLots
      : filter === "unsold"
      ? unsoldLots
      : [...soldLots, ...unsoldLots];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: "all", label: `All Outcomes (${soldLots.length + unsoldLots.length})` },
              { id: "sold", label: `Sold (${soldLots.length})` },
              { id: "unsold", label: `Unsold/Skipped (${unsoldLots.length})` },
              { id: "events", label: `Live Activity Log (${snapshot.events.length})` },
            ] as const
          ).map((tab) => (
            <Button
              key={tab.id}
              size="sm"
              variant={filter === tab.id ? "default" : "outline"}
              onClick={() => setFilter(tab.id)}
            >
              {tab.label}
            </Button>
          ))}
        </div>

        {me.isHost && unsoldLots.length > 0 && (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => onHostAction({ action: "re_auction_unsold" })}
            className="gap-1.5"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Re-auction All Unsold
          </Button>
        )}
      </div>

      {filter === "events" ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Chronological Event Feed</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 max-h-[520px] overflow-y-auto">
            {snapshot.events.map((ev) => (
              <div
                key={ev.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {ev.franchiseCode && (
                    <FranchiseBadge code={ev.franchiseCode} size="xs" />
                  )}
                  <span className="text-slate-200 truncate">{ev.summary}</span>
                </div>
                <span className="shrink-0 text-[10px] text-slate-500">
                  {new Date(ev.createdAt).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                    second: "2-digit",
                  })}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : displayedLots.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center text-sm text-slate-400">
            No completed player lots yet.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {displayedLots.map((lot) => {
            const player = playersMap.get(lot.playerId);
            if (!player) return null;
            const isSold = lot.status === "sold" && lot.soldToFranchise;

            return (
              <Card key={lot.id} className="bg-slate-900/75">
                <CardContent className="p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Badge variant={isSold ? "emerald" : "rose"}>
                        {isSold ? "SOLD" : lot.status.toUpperCase()}
                      </Badge>
                      <Badge variant="muted">{player.role}</Badge>
                    </div>
                    <div className="mt-1.5 font-bold text-white truncate">
                      {player.name}
                    </div>
                    <div className="text-xs text-slate-400">
                      {player.country} • Base {formatCurrencyLakhs(lot.basePriceLakhs)}
                    </div>
                  </div>

                  {isSold && lot.soldToFranchise ? (
                    <div className="flex items-center gap-2.5 shrink-0">
                      <div className="text-right">
                        <div className="text-sm font-black text-amber-400">
                          {formatCurrencyLakhs(lot.soldPriceLakhs)}
                        </div>
                        <div className="text-[11px] font-semibold text-slate-300">
                          {lot.soldToFranchise}
                        </div>
                      </div>
                      <FranchiseBadge code={lot.soldToFranchise} size="sm" />
                    </div>
                  ) : (
                    me.isHost && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busyId === player.id}
                        onClick={async () => {
                          setBusyId(player.id);
                          try {
                            await onHostAction({
                              action: "re_auction_unsold",
                              playerId: player.id,
                            });
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        className="gap-1 shrink-0"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Re-auction
                      </Button>
                    )
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
