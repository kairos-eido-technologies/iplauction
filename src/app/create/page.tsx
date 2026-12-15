"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Check,
  Flame,
  Gavel,
  Palette,
  Settings2,
  Timer,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { FranchiseBadge } from "@/components/franchise-badge";
import {
  FRANCHISES,
  ROOM_THEMES,
  SEASON_POOLS,
  TIMER_OPTIONS,
} from "@/lib/constants";
import { formatCurrencyLakhs } from "@/lib/format";
import {
  getOrCreateDraftToken,
  getSavedDisplayName,
  saveDisplayName,
  setStoredParticipantToken,
} from "@/lib/client-session";
import type {
  AuctionFormat,
  BasePriceMode,
  BidIncrementMode,
  FranchiseCode,
  RoastLevel,
  RoomThemeId,
} from "@/types/auction";

export default function CreateRoomPage() {
  const router = useRouter();

  const [roomName, setRoomName] = useState("Sunday Mega Auction");
  const [hostDisplayName, setHostDisplayName] = useState(() =>
    getSavedDisplayName()
  );
  const [hostFranchiseCode, setHostFranchiseCode] =
    useState<FranchiseCode | null>("CSK");

  const [seasonPool, setSeasonPool] = useState<string>(SEASON_POOLS[0].id);
  const [startingPurseLakhs, setStartingPurseLakhs] = useState<number>(12000);
  const [minSquadSize, setMinSquadSize] = useState<number>(15);
  const [maxSquadSize, setMaxSquadSize] = useState<number>(25);
  const [maxOverseas, setMaxOverseas] = useState<number>(8);
  const [basePriceMode, setBasePriceMode] = useState<BasePriceMode>("standard");
  const [bidIncrementMode, setBidIncrementMode] =
    useState<BidIncrementMode>("ipl_tiered");
  const [timerDurationSec, setTimerDurationSec] = useState<number>(15);
  const [customTimer, setCustomTimer] = useState<string>("");
  const [tradeCardsPerTeam, setTradeCardsPerTeam] = useState<number>(3);
  const [auctionFormat, setAuctionFormat] =
    useState<AuctionFormat>("standard");
  const [enabledFranchises, setEnabledFranchises] = useState<FranchiseCode[]>(
    FRANCHISES.map((f) => f.code)
  );
  const [themeId, setThemeId] = useState<RoomThemeId>("ipl-broadcast");
  const [roastLevel, setRoastLevel] = useState<RoastLevel>("savage");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleFranchise = (code: FranchiseCode) => {
    setEnabledFranchises((prev) => {
      if (prev.includes(code)) {
        if (prev.length <= 2) return prev; // Need at least 2 franchises
        if (hostFranchiseCode === code) setHostFranchiseCode(null);
        return prev.filter((c) => c !== code);
      }
      return [...prev, code];
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hostDisplayName.trim() || hostDisplayName.trim().length < 2) {
      setError("Please enter your display name (at least 2 characters).");
      return;
    }
    if (!roomName.trim() || roomName.trim().length < 2) {
      setError("Please enter a room name.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const token = getOrCreateDraftToken();
      saveDisplayName(hostDisplayName.trim());

      const finalTimer = customTimer
        ? Math.max(5, Math.min(120, Number(customTimer) || timerDurationSec))
        : timerDurationSec;

      const res = await fetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomName: roomName.trim(),
          hostDisplayName: hostDisplayName.trim(),
          hostFranchiseCode,
          participantToken: token,
          themeId,
          settings: {
            seasonPool,
            startingPurseLakhs,
            minSquadSize,
            maxSquadSize: Math.max(minSquadSize, maxSquadSize),
            maxOverseas,
            basePriceMode,
            bidIncrementMode,
            timerDurationSec: finalTimer,
            auctionFormat,
            enabledFranchises,
            roastLevel,
            tradeCardsPerTeam: Math.max(0, Math.min(10, tradeCardsPerTeam)),
          },
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not create room.");
      }

      setStoredParticipantToken(data.snapshot.room.code, data.participantToken);
      router.push(`/room/${data.snapshot.room.code}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create room.");
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#060A1B] text-slate-100 pb-16">
      <header className="border-b border-white/10 bg-slate-950/60 backdrop-blur-md sticky top-0 z-20">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3.5">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-sm font-semibold text-slate-300 hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </Link>
          <div className="flex items-center gap-2">
            <Gavel className="h-4 w-4 text-amber-400" />
            <span className="font-bold text-white">Create Auction Room</span>
          </div>
          <Badge variant="gold">Host Setup</Badge>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 pt-6">
        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Identity & Room Name */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Users className="h-5 w-5 text-amber-400" />
                Room & Host Identity
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Room Name
                </label>
                <Input
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  placeholder="e.g. Hostel IPL Mega Auction"
                  required
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Your Display Name (Host)
                </label>
                <Input
                  value={hostDisplayName}
                  onChange={(e) => setHostDisplayName(e.target.value)}
                  placeholder="e.g. Rhemanth"
                  required
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Claim Your Franchise (or moderate as Host Spectator)
                </label>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setHostFranchiseCode(null)}
                    className={`rounded-xl border px-3 py-2 text-xs font-bold transition cursor-pointer ${
                      hostFranchiseCode === null
                        ? "border-amber-400 bg-amber-400/20 text-amber-200"
                        : "border-white/10 bg-slate-950/60 text-slate-400 hover:text-white"
                    }`}
                  >
                    Host Only (Spectator)
                  </button>
                  {FRANCHISES.filter((f) =>
                    enabledFranchises.includes(f.code)
                  ).map((f) => {
                    const active = hostFranchiseCode === f.code;
                    return (
                      <button
                        key={f.code}
                        type="button"
                        onClick={() => setHostFranchiseCode(f.code)}
                        className={`flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                          active
                            ? "border-amber-400 bg-amber-400/20 text-white ring-1 ring-amber-400/40"
                            : "border-white/10 bg-slate-950/60 text-slate-300 hover:border-white/25"
                        }`}
                      >
                        <FranchiseBadge code={f.code} size="xs" />
                        <span>{f.code}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Purse, Squad & Pool Settings */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Settings2 className="h-5 w-5 text-sky-400" />
                Purse, Squad Rules & Player Pool
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-5">
              <div>
                <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-slate-300">
                  IPL Season / Player Pool
                </label>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {SEASON_POOLS.map((pool) => (
                    <button
                      key={pool.id}
                      type="button"
                      onClick={() => setSeasonPool(pool.id)}
                      className={`rounded-xl border p-3 text-left transition cursor-pointer ${
                        seasonPool === pool.id
                          ? "border-amber-400 bg-amber-400/15"
                          : "border-white/10 bg-slate-950/50 hover:border-white/25"
                      }`}
                    >
                      <div className="text-sm font-bold text-white">
                        {pool.name}
                      </div>
                      <div className="mt-1 text-xs text-slate-400">
                        {pool.description}
                      </div>
                    </button>
                  ))}
                </div>
                {seasonPool === "ipl-2027-official" && (
                  <div className="mt-2.5 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-200">
                    Each franchise automatically starts with its 184 official
                    IPL 2027 retained players & exact remaining purse (LSG
                    ₹47.45 Cr, KKR ₹41.65 Cr, SRH ₹40.15 Cr, DC ₹39.50 Cr, MI
                    ₹32.60 Cr, CSK ₹28.05 Cr, RR ₹27.05 Cr, PBKS ₹18.60 Cr, RCB
                    ₹14.15 Cr, GT ₹8.75 Cr), and the 282 auction players appear
                    in strict Base-Price Sets (₹2 Cr → ₹30 L, random inside each
                    set).
                  </div>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-300">
                    {seasonPool === "ipl-2027-official"
                      ? "Purse (Official 2027 Remaining)"
                      : `Starting Purse (${formatCurrencyLakhs(startingPurseLakhs)})`}
                  </label>
                  <select
                    value={startingPurseLakhs}
                    disabled={seasonPool === "ipl-2027-official"}
                    onChange={(e) =>
                      setStartingPurseLakhs(Number(e.target.value))
                    }
                    className="h-11 w-full rounded-xl border border-white/15 bg-slate-950/80 px-3 text-sm text-white"
                  >
                    <option value={8000}>₹80 Cr</option>
                    <option value={10000}>₹100 Cr</option>
                    <option value={12000}>₹120 Cr (Standard)</option>
                    <option value={15000}>₹150 Cr</option>
                    <option value={20000}>₹200 Cr</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Min Squad Size
                  </label>
                  <Input
                    type="number"
                    min={11}
                    max={25}
                    value={minSquadSize}
                    onChange={(e) => setMinSquadSize(Number(e.target.value))}
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Max Squad Size
                  </label>
                  <Input
                    type="number"
                    min={11}
                    max={30}
                    value={maxSquadSize}
                    onChange={(e) => setMaxSquadSize(Number(e.target.value))}
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Max Overseas
                  </label>
                  <Input
                    type="number"
                    min={1}
                    max={12}
                    value={maxOverseas}
                    onChange={(e) => setMaxOverseas(Number(e.target.value))}
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Base Price Mode
                  </label>
                  <select
                    value={basePriceMode}
                    onChange={(e) =>
                      setBasePriceMode(e.target.value as BasePriceMode)
                    }
                    className="h-11 w-full rounded-xl border border-white/15 bg-slate-950/80 px-3 text-sm text-white"
                  >
                    <option value="standard">Standard Tiered (₹30L–₹2Cr)</option>
                    <option value="uniform_50l">Uniform ₹50 Lakh</option>
                    <option value="uniform_200l">Uniform ₹2 Crore</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Bid Increments
                  </label>
                  <select
                    value={bidIncrementMode}
                    onChange={(e) =>
                      setBidIncrementMode(e.target.value as BidIncrementMode)
                    }
                    className="h-11 w-full rounded-xl border border-white/15 bg-slate-950/80 px-3 text-sm text-white"
                  >
                    <option value="ipl_tiered">IPL Tiered (5L/10L/20L/25L)</option>
                    <option value="fixed_25l">Fixed ₹25 Lakh</option>
                    <option value="fixed_50l">Fixed ₹50 Lakh</option>
                    <option value="fixed_100l">Fixed ₹1 Crore</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Auction Format
                  </label>
                  <select
                    value={auctionFormat}
                    onChange={(e) =>
                      setAuctionFormat(e.target.value as AuctionFormat)
                    }
                    className="h-11 w-full rounded-xl border border-white/15 bg-slate-950/80 px-3 text-sm text-white"
                  >
                    <option value="marquee_first">Marquee First (Classic)</option>
                    <option value="standard">Standard Sets</option>
                    <option value="accelerated">Accelerated (Top Form First)</option>
                  </select>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Timer & Available Franchises */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Timer className="h-5 w-5 text-emerald-400" />
                Timer & Available Franchises
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-5">
              <div>
                <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Auction Countdown Timer
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  {TIMER_OPTIONS.map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => {
                        setTimerDurationSec(sec);
                        setCustomTimer("");
                      }}
                      className={`rounded-xl border px-4 py-2 text-sm font-bold transition cursor-pointer ${
                        timerDurationSec === sec && !customTimer
                          ? "border-amber-400 bg-amber-400 text-slate-950"
                          : "border-white/15 bg-slate-950/60 text-slate-200 hover:border-white/30"
                      }`}
                    >
                      {sec}s
                    </button>
                  ))}
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      min={5}
                      max={120}
                      placeholder="Custom (s)"
                      value={customTimer}
                      onChange={(e) => setCustomTimer(e.target.value)}
                      className="w-32 h-10"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Trade Cards per Franchise ({tradeCardsPerTeam === 0 ? "Disabled" : `${tradeCardsPerTeam} Cards`})
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  {[0, 3, 4, 5].map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => setTradeCardsPerTeam(cnt)}
                      className={`rounded-xl border px-4 py-2 text-sm font-bold transition cursor-pointer ${
                        tradeCardsPerTeam === cnt
                          ? "border-emerald-400 bg-emerald-400 text-slate-950"
                          : "border-white/15 bg-slate-950/60 text-slate-200 hover:border-white/30"
                      }`}
                    >
                      {cnt === 0 ? "0 (Off)" : `${cnt} Cards`}
                    </button>
                  ))}
                  <div className="flex items-center gap-2">
                    <Input
                      type="number"
                      min={0}
                      max={10}
                      value={tradeCardsPerTeam}
                      onChange={(e) =>
                        setTradeCardsPerTeam(
                          Math.max(0, Math.min(10, Number(e.target.value) || 0))
                        )
                      }
                      className="w-24 h-10"
                    />
                  </div>
                </div>
                <p className="mt-1.5 text-[11px] text-slate-400">
                  Allows player/cash swaps pinned in Live Chat for 3 minutes (retained & bought players). Host can also change this dynamically later.
                </p>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                    Enabled Franchises ({enabledFranchises.length}/10)
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setEnabledFranchises(FRANCHISES.map((f) => f.code))
                    }
                    className="text-xs font-semibold text-amber-400 hover:underline cursor-pointer"
                  >
                    Select All 10
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {FRANCHISES.map((f) => {
                    const selected = enabledFranchises.includes(f.code);
                    return (
                      <button
                        key={f.code}
                        type="button"
                        onClick={() => toggleFranchise(f.code)}
                        className={`flex items-center justify-between rounded-xl border p-2.5 text-left transition cursor-pointer ${
                          selected
                            ? "border-emerald-400/50 bg-emerald-500/10 text-white"
                            : "border-white/10 bg-slate-950/40 text-slate-500"
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <FranchiseBadge code={f.code} size="xs" />
                          <span className="text-xs font-bold">{f.code}</span>
                        </div>
                        {selected && (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Theme & AI Roast Level */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Palette className="h-5 w-5 text-pink-400" />
                Broadcast Theme & AI Roast Level
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="grid gap-2.5 sm:grid-cols-5">
                {Object.values(ROOM_THEMES).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setThemeId(t.id)}
                    className={`rounded-xl border p-3 text-left transition cursor-pointer ${
                      themeId === t.id
                        ? "border-amber-400 ring-1 ring-amber-400/50"
                        : "border-white/10 hover:border-white/25"
                    }`}
                    style={{ background: t.bgSecondary }}
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className="h-3 w-3 rounded-full"
                        style={{ backgroundColor: t.accentPrimary }}
                      />
                      <span
                        className="h-3 w-3 rounded-full"
                        style={{ backgroundColor: t.accentSecondary }}
                      />
                    </div>
                    <div className="mt-2 text-xs font-bold text-white">
                      {t.name}
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-400 leading-snug">
                      {t.description}
                    </div>
                  </button>
                ))}
              </div>

              <div>
                <label className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-300">
                  <Flame className="h-3.5 w-3.5 text-rose-400" />
                  Post-Auction AI Roast Intensity
                </label>
                <div className="grid grid-cols-3 gap-2.5">
                  {(
                    [
                      { id: "friendly", label: "Friendly", desc: "Light banter" },
                      { id: "savage", label: "Savage", desc: "Brutally honest" },
                      { id: "no_mercy", label: "No Mercy", desc: "Full roast mode" },
                    ] as const
                  ).map((lvl) => (
                    <button
                      key={lvl.id}
                      type="button"
                      onClick={() => setRoastLevel(lvl.id)}
                      className={`rounded-xl border p-3 text-left transition cursor-pointer ${
                        roastLevel === lvl.id
                          ? "border-rose-400 bg-rose-500/15 text-white"
                          : "border-white/10 bg-slate-950/60 text-slate-300"
                      }`}
                    >
                      <div className="text-sm font-bold">{lvl.label}</div>
                      <div className="text-[11px] text-slate-400">{lvl.desc}</div>
                    </button>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 p-3.5 text-sm font-medium text-rose-200">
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
              ? "Creating Private Auction Room..."
              : "Launch Private Auction Room"}
          </Button>
        </form>
      </main>
    </div>
  );
}
