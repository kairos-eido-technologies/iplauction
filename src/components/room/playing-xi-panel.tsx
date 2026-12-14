"use client";

import { useMemo, useState } from "react";
import { CheckCircle2, Crown, Plane, Shield, Sparkles, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { FranchiseBadge } from "@/components/franchise-badge";
import { FRANCHISE_MAP } from "@/lib/constants";
import { formatCurrencyLakhs } from "@/lib/format";
import type { PublicRoomSnapshot, RoomMember } from "@/types/auction";

interface PlayingXIPanelProps {
  snapshot: PublicRoomSnapshot;
  me: RoomMember;
  onSubmitXI: (payload: {
    playerIds: string[];
    captainId: string;
    viceCaptainId: string;
    impactPlayerId: string;
  }) => Promise<void>;
}

export function PlayingXIPanel({
  snapshot,
  me,
  onSubmitXI,
}: PlayingXIPanelProps) {
  const playersMap = useMemo(
    () => new Map(snapshot.players.map((p) => [p.id, p])),
    [snapshot.players]
  );

  const mySquad = useMemo(
    () => snapshot.squads.filter((s) => s.memberId === me.id),
    [snapshot.squads, me.id]
  );

  const existingSubmission = snapshot.submissions.find(
    (s) => s.memberId === me.id
  );

  const [selectedXI, setSelectedXI] = useState<string[]>(
    () => existingSubmission?.playerIds ?? mySquad.slice(0, 11).map((s) => s.playerId)
  );
  const [captainId, setCaptainId] = useState<string>(
    () => existingSubmission?.captainId ?? mySquad[0]?.playerId ?? ""
  );
  const [viceCaptainId, setViceCaptainId] = useState<string>(
    () => existingSubmission?.viceCaptainId ?? mySquad[1]?.playerId ?? ""
  );
  const [impactPlayerId, setImpactPlayerId] = useState<string>(
    () => existingSubmission?.impactPlayerId ?? mySquad[11]?.playerId ?? ""
  );

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  const maxOverseasXI = Math.min(4, snapshot.settings.maxOverseas);
  const overseasInXI = selectedXI.filter(
    (id) => playersMap.get(id)?.isOverseas
  ).length;

  const toggleXIPlayer = (playerId: string) => {
    setSavedNotice(false);
    setSelectedXI((prev) => {
      if (prev.includes(playerId)) {
        const next = prev.filter((id) => id !== playerId);
        if (captainId === playerId) setCaptainId("");
        if (viceCaptainId === playerId) setViceCaptainId("");
        return next;
      }
      if (prev.length >= 11) return prev;
      if (impactPlayerId === playerId) setImpactPlayerId("");
      return [...prev, playerId];
    });
  };

  const remainingForImpact = mySquad.filter(
    (s) => !selectedXI.includes(s.playerId)
  );

  const validationError = useMemo(() => {
    if (me.role !== "player") return "Spectators view only.";
    if (mySquad.length < 12) {
      return `You need at least 12 players (11 XI + 1 Impact Player). You currently own ${mySquad.length}.`;
    }
    if (selectedXI.length !== 11) {
      return `Select exactly 11 players for your Playing XI (${selectedXI.length}/11).`;
    }
    if (overseasInXI > maxOverseasXI) {
      return `Max ${maxOverseasXI} overseas players allowed in Playing XI (currently ${overseasInXI}).`;
    }
    if (!captainId || !selectedXI.includes(captainId)) {
      return "Choose a Captain from your Playing XI.";
    }
    if (!viceCaptainId || !selectedXI.includes(viceCaptainId)) {
      return "Choose a Vice-Captain from your Playing XI.";
    }
    if (captainId === viceCaptainId) {
      return "Captain and Vice-Captain must be two different players.";
    }
    if (!impactPlayerId || selectedXI.includes(impactPlayerId)) {
      return "Select 1 Impact Player from outside your Playing XI.";
    }
    return null;
  }, [
    me.role,
    mySquad.length,
    selectedXI,
    overseasInXI,
    maxOverseasXI,
    captainId,
    viceCaptainId,
    impactPlayerId,
  ]);

  const handleSave = async () => {
    if (validationError) {
      setError(validationError);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSubmitXI({
        playerIds: selectedXI,
        captainId,
        viceCaptainId,
        impactPlayerId,
      });
      setSavedNotice(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit XI");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {me.role === "player" && (
        <Card className="border-amber-400/25">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Shield className="h-5 w-5 text-amber-400" />
                Select Your Playing XI & Impact Player
              </CardTitle>
              <p className="mt-1 text-xs text-slate-400">
                Pick 11 starters (max {maxOverseasXI} overseas), assign Captain &
                Vice-Captain, and choose 1 Impact Player from the bench.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={selectedXI.length === 11 ? "emerald" : "gold"}>
                XI: {selectedXI.length}/11
              </Badge>
              <Badge variant={overseasInXI <= maxOverseasXI ? "sky" : "rose"}>
                Overseas: {overseasInXI}/{maxOverseasXI}
              </Badge>
              {existingSubmission && (
                <Badge variant="emerald">Submitted</Badge>
              )}
            </div>
          </CardHeader>

          <CardContent className="pt-5 space-y-6">
            {mySquad.length === 0 ? (
              <p className="text-sm text-slate-400">
                You haven&apos;t bought any players yet.
              </p>
            ) : (
              <>
                <div>
                  <h4 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-300">
                    Step 1 — Tap to toggle Playing XI & assign C / VC
                  </h4>
                  <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    {mySquad.map((item) => {
                      const p = playersMap.get(item.playerId);
                      if (!p) return null;
                      const inXI = selectedXI.includes(p.id);
                      const isC = captainId === p.id;
                      const isVC = viceCaptainId === p.id;

                      return (
                        <div
                          key={item.id}
                          className={`rounded-xl border p-3 transition ${
                            inXI
                              ? "border-emerald-400/60 bg-emerald-500/10"
                              : "border-white/10 bg-slate-950/60"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => toggleXIPlayer(p.id)}
                              className="text-left flex-1 min-w-0 cursor-pointer"
                            >
                              <div className="flex items-center gap-1.5">
                                <Badge variant="muted" className="text-[10px]">
                                  {p.role}
                                </Badge>
                                {p.isOverseas && (
                                  <Plane className="h-3.5 w-3.5 text-sky-400" />
                                )}
                                {inXI && (
                                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                                )}
                              </div>
                              <div className="mt-1 font-bold text-white truncate">
                                {p.name}
                              </div>
                              <div className="text-[11px] text-slate-400">
                                {formatCurrencyLakhs(item.purchasePriceLakhs)}
                              </div>
                            </button>

                            {inXI && (
                              <div className="flex gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => setCaptainId(p.id)}
                                  className={`rounded-lg px-2 py-1 text-[11px] font-black cursor-pointer ${
                                    isC
                                      ? "bg-amber-400 text-slate-950"
                                      : "bg-white/10 text-slate-300 hover:bg-white/20"
                                  }`}
                                  title="Make Captain"
                                >
                                  C
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setViceCaptainId(p.id)}
                                  className={`rounded-lg px-2 py-1 text-[11px] font-black cursor-pointer ${
                                    isVC
                                      ? "bg-sky-400 text-slate-950"
                                      : "bg-white/10 text-slate-300 hover:bg-white/20"
                                  }`}
                                  title="Make Vice-Captain"
                                >
                                  VC
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Step 2: Impact Player */}
                <div>
                  <h4 className="mb-2.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-300">
                    <Zap className="h-4 w-4 text-amber-400" />
                    Step 2 — Select 1 Impact Player (From Remaining Bench)
                  </h4>
                  {remainingForImpact.length === 0 ? (
                    <p className="text-xs text-slate-400">
                      Leave at least 1 squad player outside your Playing XI to
                      pick an Impact Player.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {remainingForImpact.map((item) => {
                        const p = playersMap.get(item.playerId);
                        if (!p) return null;
                        const active = impactPlayerId === p.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setImpactPlayerId(p.id)}
                            className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold transition cursor-pointer ${
                              active
                                ? "border-amber-400 bg-amber-400/20 text-amber-200"
                                : "border-white/10 bg-slate-950/60 text-slate-300 hover:border-white/30"
                            }`}
                          >
                            <Zap className="h-3.5 w-3.5 text-amber-400" />
                            <span>{p.name}</span>
                            <Badge variant="muted" className="text-[10px]">
                              {p.role}
                            </Badge>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Step 3: Benched Players Preview */}
                {(() => {
                  const bench = mySquad.filter(
                    (s) =>
                      !selectedXI.includes(s.playerId) &&
                      s.playerId !== impactPlayerId
                  );
                  if (bench.length === 0) return null;
                  return (
                    <div>
                      <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-400">
                        Benched Squad ({bench.length})
                      </h4>
                      <div className="flex flex-wrap gap-1.5">
                        {bench.map((b) => {
                          const p = playersMap.get(b.playerId);
                          if (!p) return null;
                          return (
                            <span
                              key={b.id}
                              className="rounded-lg border border-white/10 bg-slate-950/60 px-2.5 py-1 text-[11px] text-slate-300"
                            >
                              {p.name} ({p.role})
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                {(error || validationError) && (
                  <div className="rounded-xl border border-amber-400/30 bg-amber-400/10 px-3.5 py-2.5 text-xs text-amber-200">
                    {error || validationError}
                  </div>
                )}

                {savedNotice && (
                  <div className="rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3.5 py-2.5 text-xs font-semibold text-emerald-200">
                    Playing XI & Impact Player locked in!
                  </div>
                )}

                <Button
                  size="lg"
                  disabled={Boolean(validationError) || saving}
                  onClick={handleSave}
                  className="gap-2"
                >
                  <Sparkles className="h-4 w-4" />
                  {saving ? "Locking Lineup..." : "Lock Playing XI & Impact Player"}
                </Button>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* Team Submission Tracker for Auto AI Rank Reveal */}
      {(() => {
        const owners = snapshot.members.filter(
          (m) => !m.isKicked && m.role === "player" && m.franchiseCode
        );
        const submittedIds = new Set(snapshot.submissions.map((s) => s.memberId));
        return (
          <Card className="bg-slate-900/75 border-white/10">
            <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-amber-300">
                  Submission Progress ({snapshot.submissions.length}/{owners.length} Teams Locked)
                </div>
                <p className="text-[11px] text-slate-400">
                  AI Cricket Analyst & Final Rankings auto-reveal as soon as all eligible teams submit their Playing XI & Bench.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {owners.map((o) => {
                  const locked = submittedIds.has(o.id);
                  return (
                    <div
                      key={o.id}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-bold ${
                        locked
                          ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-200"
                          : "border-white/10 bg-slate-950/60 text-slate-400"
                      }`}
                    >
                      <FranchiseBadge code={o.franchiseCode!} size="xs" />
                      <span>{o.franchiseCode}</span>
                      <span>{locked ? "✓" : "..."}</span>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        );
      })()}

      {/* All Submitted Teams' Playing XIs */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Crown className="h-5 w-5 text-amber-400" />
            Submitted Playing XIs & Benched Players ({snapshot.submissions.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {snapshot.submissions.length === 0 ? (
            <p className="text-sm text-slate-400">
              No franchise has locked their Playing XI yet.
            </p>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {snapshot.submissions.map((sub) => {
                const owner = snapshot.members.find(
                  (m) => m.id === sub.memberId
                );
                const impact = playersMap.get(sub.impactPlayerId);
                const benched = snapshot.squads
                  .filter(
                    (s) =>
                      s.memberId === sub.memberId &&
                      !sub.playerIds.includes(s.playerId) &&
                      s.playerId !== sub.impactPlayerId
                  )
                  .map((s) => playersMap.get(s.playerId))
                  .filter(Boolean);
                return (
                  <div
                    key={sub.memberId}
                    className="rounded-2xl border border-white/10 bg-slate-950/65 p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <FranchiseBadge
                        code={sub.franchiseCode}
                        size="sm"
                        showName
                      />
                      <span className="text-xs text-slate-400">
                        {owner?.displayName ??
                          FRANCHISE_MAP[sub.franchiseCode].shortName}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 text-xs">
                      {sub.playerIds.map((pid, idx) => {
                        const p = playersMap.get(pid);
                        if (!p) return null;
                        return (
                          <div
                            key={pid}
                            className="flex items-center justify-between rounded-lg bg-white/5 px-2.5 py-1.5"
                          >
                            <span className="truncate text-slate-200">
                              {idx + 1}. {p.name}
                            </span>
                            <span className="ml-1 shrink-0 font-black text-amber-400">
                              {pid === sub.captainId
                                ? "(C)"
                                : pid === sub.viceCaptainId
                                ? "(VC)"
                                : ""}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    {impact && (
                      <div className="flex items-center justify-between rounded-xl border border-amber-400/25 bg-amber-400/10 px-3 py-2 text-xs">
                        <span className="font-bold text-amber-300 flex items-center gap-1.5">
                          <Zap className="h-3.5 w-3.5" />
                          Impact Player:
                        </span>
                        <span className="font-bold text-white">
                          {impact.name} ({impact.role})
                        </span>
                      </div>
                    )}

                    {benched.length > 0 && (
                      <div className="text-[11px] text-slate-400 border-t border-white/10 pt-2">
                        <span className="font-semibold text-slate-300">Bench: </span>
                        {benched.map((bp) => bp!.name).join(", ")}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
