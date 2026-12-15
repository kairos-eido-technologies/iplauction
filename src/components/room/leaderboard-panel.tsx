"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import confetti from "canvas-confetti";
import {
  Award,
  Crown,
  Download,
  Flame,
  Medal,
  Share2,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Trophy,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { FranchiseBadge } from "@/components/franchise-badge";
import { FRANCHISE_MAP } from "@/lib/constants";
import { formatCurrencyLakhs } from "@/lib/format";
import type {
  PublicRoomSnapshot,
  RoastLevel,
  RoomMember,
  TeamEvaluation,
} from "@/types/auction";

interface LeaderboardPanelProps {
  snapshot: PublicRoomSnapshot;
  me: RoomMember;
  onGenerateEvaluations: (roastLevel: RoastLevel) => Promise<void>;
}

export function LeaderboardPanel({
  snapshot,
  me,
  onGenerateEvaluations,
}: LeaderboardPanelProps) {
  const [roastLevel, setRoastLevel] = useState<RoastLevel>(
    snapshot.settings.roastLevel
  );
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (snapshot.evaluations.length > 0) {
      confetti({ particleCount: 90, spread: 80, origin: { y: 0.5 } });
    }
  }, [snapshot.evaluations.length]);

  const handleGenerate = async () => {
    setGenerating(true);
    setError(null);
    try {
      await onGenerateEvaluations(roastLevel);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to generate rankings"
      );
    } finally {
      setGenerating(false);
    }
  };

  const downloadPoster = async () => {
    if (snapshot.evaluations.length === 0) return;

    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1350;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Background gradient
    const grad = ctx.createLinearGradient(0, 0, 1080, 1350);
    grad.addColorStop(0, "#060A1B");
    grad.addColorStop(1, "#121D42");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1080, 1350);

    // Header
    ctx.fillStyle = "#F5B700";
    ctx.font = "bold 28px system-ui, sans-serif";
    ctx.fillText("KAIROS IPL AUCTION — FINAL LEADERBOARD", 64, 88);

    ctx.fillStyle = "#FFFFFF";
    ctx.font = "900 48px system-ui, sans-serif";
    ctx.fillText(snapshot.room.name.slice(0, 32), 64, 150);

    ctx.fillStyle = "#94A3B8";
    ctx.font = "600 22px system-ui, sans-serif";
    ctx.fillText(
      `Room ${snapshot.room.code} • Roast Level: ${roastLevel.toUpperCase()}`,
      64,
      190
    );

    // Top rows
    let y = 250;
    for (const ev of snapshot.evaluations.slice(0, 8)) {
      const f = FRANCHISE_MAP[ev.franchiseCode];
      ctx.fillStyle = "rgba(255,255,255,0.06)";
      ctx.fillRect(64, y, 952, 112);

      ctx.fillStyle = f.primaryColor;
      ctx.fillRect(64, y, 12, 112);

      ctx.fillStyle = ev.rank === 1 ? "#F5B700" : "#E2E8F0";
      ctx.font = "900 36px system-ui, sans-serif";
      ctx.fillText(`#${ev.rank}`, 96, y + 66);

      ctx.fillStyle = "#FFFFFF";
      ctx.font = "800 30px system-ui, sans-serif";
      ctx.fillText(`${ev.franchiseCode} — ${ev.ownerName}`, 180, y + 48);

      ctx.fillStyle = "#94A3B8";
      ctx.font = "500 20px system-ui, sans-serif";
      ctx.fillText(
        `Bat ${ev.battingScore} • Bowl ${ev.bowlingScore} • Bal ${ev.balanceScore} • Form ${ev.formScore}`,
        180,
        y + 84
      );

      ctx.fillStyle = "#34D399";
      ctx.font = "900 38px system-ui, sans-serif";
      ctx.fillText(`${ev.overallScore}/100`, 850, y + 68);

      y += 128;
    }

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/png")
    );
    if (!blob) return;

    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `kairos-ipl-${snapshot.room.code}-leaderboard.png`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const shareSummaryText = async () => {
    const lines = [
      `🏆 ${snapshot.room.name} — Kairos IPL Auction Final Rankings`,
      ...snapshot.evaluations.map(
        (ev) =>
          `#${ev.rank} ${ev.franchiseCode} (${ev.ownerName}) — ${ev.overallScore}/100`
      ),
    ].join("\n");

    if (navigator.share) {
      await navigator.share({ title: "Kairos IPL Leaderboard", text: lines }).catch(() => {});
    } else {
      await navigator.clipboard.writeText(lines).catch(() => {});
    }
  };

  const top3 = snapshot.evaluations.slice(0, 3);

  return (
    <div className="space-y-6">
      {/* Host Trigger & Roast Mode Bar */}
      <Card className="border-amber-400/25 bg-slate-900/80">
        <CardContent className="p-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Flame className="h-5 w-5 text-rose-400" />
              <h2 className="text-xl font-black text-white">
                AI Cricket Analyst & Final Leaderboard
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Numerical ratings are computed by our deterministic cricket engine;
              AI commentary uses your actual squad & auction prices.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {me.isHost && (
              <>
                <select
                  value={roastLevel}
                  onChange={(e) => setRoastLevel(e.target.value as RoastLevel)}
                  className="h-10 rounded-xl border border-white/15 bg-slate-950/80 px-3 text-xs font-bold text-white"
                >
                  <option value="friendly">Roast: Friendly</option>
                  <option value="savage">Roast: Savage</option>
                  <option value="no_mercy">Roast: No Mercy</option>
                </select>
                <Button
                  size="default"
                  disabled={generating}
                  onClick={handleGenerate}
                  className="gap-2"
                >
                  <Sparkles className="h-4 w-4" />
                  {generating
                    ? "Analyzing Squads..."
                    : snapshot.evaluations.length > 0
                    ? "Re-run Analyst"
                    : "Reveal Final Rankings"}
                </Button>
              </>
            )}
            {snapshot.evaluations.length > 0 && (
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={downloadPoster}
                  className="gap-1.5"
                >
                  <Download className="h-4 w-4" />
                  Poster PNG
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={shareSummaryText}
                  className="gap-1.5"
                >
                  <Share2 className="h-4 w-4" />
                  Share
                </Button>
              </>
            )}
          </div>
        </CardContent>
      </Card>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 p-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {snapshot.evaluations.length === 0 ? (
        <Card>
          <CardContent className="p-10 text-center space-y-3">
            <Trophy className="h-10 w-10 text-amber-400 mx-auto" />
            <h3 className="text-xl font-bold text-white">
              Waiting for Final Analysis
            </h3>
            <p className="max-w-md mx-auto text-sm text-slate-400">
              Once team owners submit their Playing XI and Impact Player, the
              host can click &ldquo;Reveal Final Rankings&rdquo; to launch the
              podium & Savage Cricket Roast.
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Dramatic Top 3 Podium */}
          <div className="grid gap-4 md:grid-cols-3">
            {top3.map((ev, idx) => {
              const medalColor =
                idx === 0
                  ? "border-amber-400 bg-gradient-to-b from-amber-400/20 to-slate-950/90"
                  : idx === 1
                  ? "border-slate-300/60 bg-gradient-to-b from-slate-300/15 to-slate-950/90"
                  : "border-orange-400/60 bg-gradient-to-b from-orange-500/15 to-slate-950/90";

              return (
                <motion.div
                  key={ev.memberId}
                  initial={{ opacity: 0, y: 24, scale: 0.94 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ delay: idx * 0.18, duration: 0.45 }}
                  className={`rounded-2xl border-2 p-5 shadow-2xl space-y-3 ${medalColor}`}
                >
                  <div className="flex items-center justify-between">
                    <Badge
                      variant={idx === 0 ? "gold" : idx === 1 ? "default" : "muted"}
                      className="text-xs font-black"
                    >
                      {idx === 0 ? (
                        <Trophy className="h-3.5 w-3.5 mr-1" />
                      ) : (
                        <Medal className="h-3.5 w-3.5 mr-1" />
                      )}
                      {idx === 0
                        ? "CHAMPION #1"
                        : idx === 1
                        ? "RUNNER-UP #2"
                        : "3RD PLACE"}
                    </Badge>
                    <span className="text-3xl font-black text-white">
                      {ev.overallScore}
                      <span className="text-sm font-medium text-slate-400">
                        /100
                      </span>
                    </span>
                  </div>

                  <FranchiseBadge
                    code={ev.franchiseCode}
                    size="lg"
                    showName
                  />
                  <div className="text-xs font-semibold text-slate-300">
                    Owner: {ev.ownerName}
                  </div>
                  <p className="text-xs text-slate-200 italic leading-relaxed border-t border-white/10 pt-2.5">
                    &ldquo;{ev.roast}&rdquo;
                  </p>
                </motion.div>
              );
            })}
          </div>

          {/* Full Detailed Rankings */}
          <div className="space-y-4">
            {snapshot.evaluations.map((ev: TeamEvaluation) => (
              <Card key={ev.memberId} className="bg-slate-900/80">
                <CardHeader className="border-b border-white/10 pb-4 flex flex-row flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-400/15 font-black text-amber-300 border border-amber-400/30">
                      #{ev.rank}
                    </div>
                    <FranchiseBadge
                      code={ev.franchiseCode}
                      size="md"
                      showName
                    />
                  </div>
                  <div className="flex items-center gap-3">
                    <Badge variant="muted" className="text-[10px]">
                      Analyst: {ev.aiProvider}
                    </Badge>
                    <div className="text-right">
                      <div className="text-2xl font-black text-emerald-400">
                        {ev.overallScore}/100
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Owner: {ev.ownerName}
                      </div>
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="pt-4 space-y-4">
                  {/* 3 Evaluation Layers: Playing XI, Impact Player, Overall Squad */}
                  <div className="grid gap-2.5 sm:grid-cols-3">
                    <div className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-3">
                      <div className="flex items-center justify-between text-[11px] font-bold text-amber-300">
                        <span>Playing XI</span>
                        <span className="text-base font-black text-white">
                          {ev.playingXiScore}/100
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-300 leading-snug">
                        {ev.playingXiSummary || `Bat ${ev.battingScore} • Bowl ${ev.bowlingScore} • Form ${ev.formScore}`}
                      </p>
                    </div>
                    <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-3">
                      <div className="flex items-center justify-between text-[11px] font-bold text-emerald-300">
                        <span className="inline-flex items-center gap-1">
                          <Zap className="h-3.5 w-3.5" />
                          Impact Player
                        </span>
                        <span className="text-base font-black text-white">
                          {ev.impactPlayerScore}/100
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-300 leading-snug">
                        {ev.impactVerdict || ev.bestImpactChoice}
                      </p>
                    </div>
                    <div className="rounded-xl border border-sky-400/30 bg-sky-500/10 p-3">
                      <div className="flex items-center justify-between text-[11px] font-bold text-sky-300">
                        <span>Overall Squad &amp; Bench</span>
                        <span className="text-base font-black text-white">
                          {ev.overallSquadScore}/100
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-300 leading-snug">
                        {ev.overallSquadVerdict || `Balance ${ev.balanceScore}/100`}
                      </p>
                    </div>
                  </div>

                  {/* AI Captaincy Selection & Verdict */}
                  {(ev.recommendedCaptain || ev.selectedCaptain || ev.captainVerdict) && (
                    <div className="rounded-xl border border-amber-400/30 bg-slate-950/70 p-3.5 text-xs space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-black text-amber-300">
                          <Crown className="h-4 w-4" />
                          AI Captain Selection &amp; Verdict
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {ev.selectedCaptain && (
                            <Badge variant="muted" className="text-[10px]">
                              Owner Pick: {ev.selectedCaptain.playerName}
                              {ev.selectedViceCaptain
                                ? ` (VC: ${ev.selectedViceCaptain.playerName})`
                                : ""}
                            </Badge>
                          )}
                          {ev.recommendedCaptain && (
                            <Badge variant="gold" className="text-[10px]">
                              AI Captain: {ev.recommendedCaptain.playerName} ({ev.recommendedCaptain.role})
                            </Badge>
                          )}
                        </div>
                      </div>
                      <p className="text-slate-200 leading-relaxed">
                        {ev.captainVerdict}
                      </p>
                    </div>
                  )}

                  {/* 4 Core Pillar Scores */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {[
                      { label: "Batting", val: ev.battingScore },
                      { label: "Bowling", val: ev.bowlingScore },
                      { label: "Squad Balance", val: ev.balanceScore },
                      { label: "Recent Form", val: ev.formScore },
                    ].map((pill) => (
                      <div
                        key={pill.label}
                        className="rounded-xl border border-white/10 bg-slate-950/60 p-3"
                      >
                        <div className="text-[11px] text-slate-400">
                          {pill.label}
                        </div>
                        <div className="mt-0.5 text-xl font-black text-white">
                          {pill.val}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Detailed Category Pills */}
                  <div className="flex flex-wrap gap-2 text-[11px]">
                    {Object.entries(ev.subScores).map(([key, val]) => (
                      <span
                        key={key}
                        className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-slate-300"
                      >
                        {key.replace(/([A-Z])/g, " $1").trim()}:{" "}
                        <strong className="text-white">{val}</strong>
                      </span>
                    ))}
                  </div>

                  {/* Verdict + Roast */}
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="rounded-xl border border-sky-400/20 bg-sky-500/10 p-3.5 text-xs space-y-1">
                      <div className="font-bold text-sky-300 flex items-center gap-1.5">
                        <Award className="h-4 w-4" />
                        AI Tactical Verdict
                      </div>
                      <p className="text-slate-200 leading-relaxed">
                        {ev.verdict}
                      </p>
                    </div>
                    <div className="rounded-xl border border-rose-400/25 bg-rose-500/10 p-3.5 text-xs space-y-1">
                      <div className="font-bold text-rose-300 flex items-center gap-1.5">
                        <Flame className="h-4 w-4" />
                        Savage Cricket Roast ({ev.roastLevel.replace("_", " ")})
                      </div>
                      <p className="text-slate-100 leading-relaxed">
                        {ev.roast}
                      </p>
                    </div>
                  </div>

                  {/* Bargains & Mistakes */}
                  <div className="grid gap-2.5 sm:grid-cols-3 text-xs">
                    <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3">
                      <div className="flex items-center gap-1.5 font-bold text-emerald-400">
                        <TrendingUp className="h-3.5 w-3.5" />
                        Best Bargain
                      </div>
                      <div className="mt-1 font-semibold text-white">
                        {ev.bestBargain
                          ? `${ev.bestBargain.playerName} (${formatCurrencyLakhs(ev.bestBargain.priceLakhs)})`
                          : "N/A"}
                      </div>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3">
                      <div className="flex items-center gap-1.5 font-bold text-rose-400">
                        <TrendingDown className="h-3.5 w-3.5" />
                        Most Overpriced
                      </div>
                      <div className="mt-1 font-semibold text-white">
                        {ev.mostOverpriced
                          ? `${ev.mostOverpriced.playerName} (${formatCurrencyLakhs(ev.mostOverpriced.priceLakhs)})`
                          : "N/A"}
                      </div>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3">
                      <div className="font-bold text-amber-300">
                        Impact Player & Weakness
                      </div>
                      <div className="mt-1 text-slate-300">
                        {ev.bestImpactChoice}
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
