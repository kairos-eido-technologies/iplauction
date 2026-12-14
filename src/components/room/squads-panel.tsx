"use client";

import { useMemo, useState } from "react";
import { Plane } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { FranchiseBadge } from "@/components/franchise-badge";
import { FRANCHISE_MAP } from "@/lib/constants";
import { formatCurrencyLakhs } from "@/lib/format";
import type { PublicRoomSnapshot, RoomMember } from "@/types/auction";

interface SquadsPanelProps {
  snapshot: PublicRoomSnapshot;
  me: RoomMember;
}

export function SquadsPanel({ snapshot, me }: SquadsPanelProps) {
  const playersMap = useMemo(
    () => new Map(snapshot.players.map((p) => [p.id, p])),
    [snapshot.players]
  );

  const owners = snapshot.members.filter(
    (m) => !m.isKicked && m.role === "player" && m.franchiseCode
  );

  const [selectedMemberId, setSelectedMemberId] = useState<string>(
    me.role === "player" ? me.id : owners[0]?.id ?? ""
  );

  const activeOwner =
    owners.find((o) => o.id === selectedMemberId) ?? owners[0];

  return (
    <div className="space-y-6">
      {/* All Teams Overview Strip */}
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
                {owner.id === me.id && <Badge variant="gold">YOU</Badge>}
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
                  BAT {roleCounts.BAT} • WK {roleCounts.WK} • AR {roleCounts.AR} • BOWL{" "}
                  {roleCounts.BOWL}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Selected Franchise Roster Detail */}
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
                  {formatCurrencyLakhs(snapshot.settings.startingPurseLakhs)} •
                  Remaining{" "}
                  <strong className="text-emerald-400">
                    {formatCurrencyLakhs(activeOwner.purseRemainingLakhs)}
                  </strong>
                </p>
              </div>
            </div>
          </CardHeader>

          <CardContent className="pt-4">
            {(() => {
              const list = snapshot.squads.filter(
                (s) => s.memberId === activeOwner.id
              );
              if (list.length === 0) {
                return (
                  <p className="py-6 text-center text-sm text-slate-400">
                    No players purchased yet.
                  </p>
                );
              }
              return (
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {list.map((item) => {
                    const p = playersMap.get(item.playerId);
                    if (!p) return null;
                    return (
                      <div
                        key={item.id}
                        className="flex items-center justify-between rounded-xl border border-white/10 bg-slate-950/60 p-3"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <Badge variant="muted" className="text-[10px]">
                              {p.role}
                            </Badge>
                            {item.isRetained ? (
                              <Badge variant="sky" className="text-[10px]">
                                RETAINED
                              </Badge>
                            ) : (
                              <Badge variant="emerald" className="text-[10px]">
                                AUCTION
                              </Badge>
                            )}
                            {p.isOverseas && (
                              <Plane className="h-3.5 w-3.5 text-sky-400" />
                            )}
                          </div>
                          <div className="mt-1 font-bold text-white truncate">
                            {p.name}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {p.country}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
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
    </div>
  );
}
