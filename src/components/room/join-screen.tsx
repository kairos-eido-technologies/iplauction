"use client";

import { useState } from "react";
import { Eye, Lock, ShieldCheck, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { FranchiseBadge } from "@/components/franchise-badge";
import { FRANCHISE_MAP } from "@/lib/constants";
import {
  getOrCreateDraftToken,
  getSavedDisplayName,
  saveDisplayName,
  setStoredParticipantToken,
} from "@/lib/client-session";
import type { FranchiseCode, PublicRoomSnapshot } from "@/types/auction";

interface JoinScreenProps {
  snapshot: PublicRoomSnapshot;
  onJoined: (snapshot: PublicRoomSnapshot, token: string) => void;
}

export function JoinScreen({ snapshot, onJoined }: JoinScreenProps) {
  const [displayName, setDisplayName] = useState(() => getSavedDisplayName());
  const [selectedFranchise, setSelectedFranchise] =
    useState<FranchiseCode | null>(null);
  const [joinAsSpectator, setJoinAsSpectator] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const occupiedMap = new Map<FranchiseCode, string>();
  for (const m of snapshot.members) {
    if (!m.isKicked && m.role === "player" && m.franchiseCode) {
      occupiedMap.set(m.franchiseCode, m.displayName);
    }
  }

  const availableFranchises = snapshot.settings.enabledFranchises.filter(
    (code) => !occupiedMap.has(code)
  );
  const allOccupied = availableFranchises.length === 0;

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = displayName.trim();
    if (cleanName.length < 2) {
      setError("Enter a display name of at least 2 characters.");
      return;
    }

    const useSpectator = allOccupied || joinAsSpectator;
    if (!useSpectator && !selectedFranchise) {
      setError("Select an available IPL franchise or choose Spectator mode.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const token = getOrCreateDraftToken();
      saveDisplayName(cleanName);

      const res = await fetch(`/api/rooms/${snapshot.room.code}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: cleanName,
          role: useSpectator ? "spectator" : "player",
          franchiseCode: useSpectator ? null : selectedFranchise,
          participantToken: token,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to join room.");

      setStoredParticipantToken(snapshot.room.code, data.participantToken);
      onJoined(data.snapshot, data.participantToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to join room.");
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <Card className="border-white/15 bg-slate-900/85 shadow-2xl">
        <CardHeader className="border-b border-white/10 pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <Badge variant="gold">Room {snapshot.room.code}</Badge>
              <CardTitle className="mt-2 text-2xl sm:text-3xl">
                {snapshot.room.name}
              </CardTitle>
              <p className="mt-1 text-sm text-slate-400">
                Enter your display name and claim an IPL franchise to enter the
                auction.
              </p>
            </div>
            <div className="text-right">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Franchises Available
              </div>
              <div className="text-2xl font-black text-amber-400">
                {availableFranchises.length} /{" "}
                {snapshot.settings.enabledFranchises.length}
              </div>
            </div>
          </div>
        </CardHeader>

        <CardContent className="pt-6">
          {snapshot.room.isEntryLocked ? (
            <div className="flex flex-col items-center justify-center py-12 text-center space-y-3">
              <Lock className="h-10 w-10 text-rose-400" />
              <h3 className="text-xl font-bold text-white">
                Room Entry is Locked
              </h3>
              <p className="max-w-md text-sm text-slate-400">
                The host has closed entry for new participants. Ask the host to
                unlock room entry if you need to join.
              </p>
            </div>
          ) : (
            <form onSubmit={handleJoin} className="space-y-6">
              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Your Display Name
                </label>
                <Input
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Enter your name (e.g. Aarav, Vikram)"
                  className="max-w-md h-12 text-base"
                  required
                />
              </div>

              <div>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Select Your IPL Franchise
                  </label>
                  {allOccupied && (
                    <Badge variant="sky">
                      All franchises taken — Spectator mode ready
                    </Badge>
                  )}
                </div>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {snapshot.settings.enabledFranchises.map((code) => {
                    const franchise = FRANCHISE_MAP[code];
                    const occupiedBy = occupiedMap.get(code);
                    const isSelected =
                      !joinAsSpectator && selectedFranchise === code;

                    return (
                      <button
                        key={code}
                        type="button"
                        disabled={Boolean(occupiedBy)}
                        onClick={() => {
                          setJoinAsSpectator(false);
                          setSelectedFranchise(code);
                        }}
                        className={`relative flex items-center gap-3 rounded-2xl border p-3.5 text-left transition ${
                          occupiedBy
                            ? "cursor-not-allowed border-white/5 bg-slate-950/60 opacity-60"
                            : isSelected
                            ? "cursor-pointer border-amber-400 bg-amber-400/15 ring-2 ring-amber-400/40"
                            : "cursor-pointer border-white/10 bg-slate-950/50 hover:border-white/30"
                        }`}
                      >
                        <FranchiseBadge code={code} size="md" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-bold text-white">
                            {franchise.name}
                          </div>
                          {occupiedBy ? (
                            <div className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-rose-300">
                              <UserCheck className="h-3 w-3 shrink-0" />
                              <span className="truncate">
                                Owned by {occupiedBy}
                              </span>
                            </div>
                          ) : (
                            <div className="mt-0.5 text-xs font-medium text-emerald-400">
                              Available • {franchise.tagline}
                            </div>
                          )}
                        </div>
                        {isSelected && (
                          <ShieldCheck className="h-5 w-5 shrink-0 text-amber-400" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Spectator Option */}
              <div className="rounded-2xl border border-white/10 bg-slate-950/50 p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <Eye className="h-5 w-5 text-sky-400 mt-0.5 shrink-0" />
                  <div>
                    <div className="text-sm font-bold text-white">
                      {allOccupied
                        ? "All Franchises Occupied — Enter as Spectator"
                        : "Prefer to Watch? Join as Spectator"}
                    </div>
                    <p className="text-xs text-slate-400">
                      Watch live bids, inspect squads, chat & send GIFs without
                      owning a team.
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant={allOccupied || joinAsSpectator ? "default" : "outline"}
                  size="sm"
                  onClick={() => {
                    setJoinAsSpectator(true);
                    setSelectedFranchise(null);
                  }}
                >
                  {allOccupied || joinAsSpectator
                    ? "Spectator Selected"
                    : "Choose Spectator"}
                </Button>
              </div>

              {error && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 p-3 text-sm text-rose-200">
                  {error}
                </div>
              )}

              <Button
                type="submit"
                size="xl"
                disabled={submitting}
                className="w-full"
              >
                {submitting
                  ? "Entering Auction Room..."
                  : allOccupied || joinAsSpectator
                  ? "Enter as Spectator"
                  : selectedFranchise
                  ? `Claim ${selectedFranchise} & Enter Room`
                  : "Select a Franchise to Enter"}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
