"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Flame,
  Gavel,
  MessageSquare,
  PlusCircle,
  ShieldCheck,
  Sparkles,
  Trophy,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { FranchiseBadge } from "@/components/franchise-badge";
import { FRANCHISES } from "@/lib/constants";

export default function LandingPage() {
  const router = useRouter();
  const [joinCode, setJoinCode] = useState("");
  const [joinError, setJoinError] = useState<string | null>(null);

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCode
      .trim()
      .toUpperCase()
      .replace(/^.*\/ROOM\//, "")
      .replace(/[^A-Z0-9]/g, "");
    if (cleaned.length < 4) {
      setJoinError("Enter a valid 6-character room code or paste a room link.");
      return;
    }
    setJoinError(null);
    router.push(`/room/${cleaned}`);
  };

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#060A1B] text-slate-100">
      {/* Stadium Floodlight Backdrop */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(circle at 20% 0%, rgba(245,183,0,0.16), transparent 42%), radial-gradient(circle at 85% 12%, rgba(0,212,255,0.14), transparent 40%), radial-gradient(circle at 50% 95%, rgba(236,72,153,0.1), transparent 45%)",
        }}
      />

      <header className="relative z-10 mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 text-slate-950 shadow-lg shadow-amber-500/25">
            <Gavel className="h-5 w-5" />
          </div>
          <div>
            <span className="text-base font-black tracking-tight text-white sm:text-lg">
              KAIROS <span className="text-amber-400">IPL</span>
            </span>
            <p className="text-[10px] font-medium uppercase tracking-widest text-slate-400">
              Private Multiplayer Auction
            </p>
          </div>
        </div>
        <Link href="/create">
          <Button size="sm" className="gap-1.5">
            <PlusCircle className="h-4 w-4" />
            Create Room
          </Button>
        </Link>
      </header>

      <main className="relative z-10 mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-6 sm:pt-12">
        <div className="grid gap-8 lg:grid-cols-12 lg:items-center">
          {/* Left Hero */}
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="lg:col-span-7 space-y-6"
          >
            <div className="inline-flex items-center gap-2 rounded-full border border-amber-400/30 bg-amber-400/10 px-3.5 py-1.5 text-xs font-semibold text-amber-300">
              <Sparkles className="h-3.5 w-3.5" />
              Zero Login Required • Instant Link Invite • Real-Time Sync
            </div>

            <h1 className="text-4xl font-black tracking-tight text-white sm:text-5xl lg:text-6xl leading-[1.05]">
              Run a Prime-Time{" "}
              <span className="bg-gradient-to-r from-amber-300 via-amber-400 to-orange-400 bg-clip-text text-transparent">
                IPL Auction
              </span>{" "}
              With Friends.
            </h1>

            <p className="max-w-xl text-base text-slate-300 sm:text-lg leading-relaxed">
              Create a private room, share one link on WhatsApp, claim your IPL
              franchise, outbid your rivals in real time, pick your Playing XI &
              Impact Player, and let the AI Analyst roast your draft.
            </p>

            {/* Primary Actions */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <Link href="/create" className="w-full sm:w-auto">
                <Button size="xl" className="w-full sm:w-auto gap-2.5">
                  <Gavel className="h-5 w-5" />
                  Create Private Room
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
              <a href="#join-box" className="w-full sm:w-auto">
                <Button
                  variant="secondary"
                  size="xl"
                  className="w-full sm:w-auto"
                >
                  Join With Code
                </Button>
              </a>
            </div>

            {/* Franchise Strip */}
            <div className="pt-2">
              <p className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                10 IPL Franchises Ready to Claim
              </p>
              <div className="flex flex-wrap gap-2">
                {FRANCHISES.map((f) => (
                  <FranchiseBadge key={f.code} code={f.code} size="sm" />
                ))}
              </div>
            </div>
          </motion.div>

          {/* Right Join / Quick Card */}
          <motion.div
            id="join-box"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.1 }}
            className="lg:col-span-5"
          >
            <Card className="border-amber-400/25 bg-slate-900/85 shadow-2xl shadow-amber-500/5">
              <CardContent className="p-6 space-y-5">
                <div className="flex items-center justify-between">
                  <div>
                    <Badge variant="gold">Private Access Only</Badge>
                    <h2 className="mt-2 text-2xl font-extrabold text-white">
                      Join an Auction Room
                    </h2>
                    <p className="text-sm text-slate-400">
                      Paste your invite link or enter the 6-character code.
                    </p>
                  </div>
                </div>

                <form onSubmit={handleJoinSubmit} className="space-y-3">
                  <div>
                    <label
                      htmlFor="room-code-input"
                      className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-300"
                    >
                      Room Code or Invite URL
                    </label>
                    <Input
                      id="room-code-input"
                      value={joinCode}
                      onChange={(e) => {
                        setJoinCode(e.target.value);
                        if (joinError) setJoinError(null);
                      }}
                      placeholder="e.g. KAI742"
                      className="h-12 text-base font-mono uppercase tracking-widest"
                    />
                  </div>
                  {joinError && (
                    <p className="text-xs font-medium text-rose-400">
                      {joinError}
                    </p>
                  )}
                  <Button type="submit" size="lg" className="w-full gap-2">
                    Enter Room
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </form>

                <div className="border-t border-white/10 pt-4 text-xs text-slate-400 space-y-1.5">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                    <span>No email, password, or public matchmaking.</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-sky-400 shrink-0" />
                    <span>
                      All franchises taken? Join instantly as a Spectator.
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </motion.div>
        </div>

        {/* Highlights Grid */}
        <section className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              icon: Gavel,
              color: "text-amber-400",
              title: "Authoritative Bidding",
              desc: "Server-validated purse, overseas caps, squad limits & atomic synchronized countdowns.",
            },
            {
              icon: MessageSquare,
              color: "text-sky-400",
              title: "Live Chat, Emojis & GIFs",
              desc: "Team-badged banter, instant reactions, GIF search & auctioneer system feed.",
            },
            {
              icon: Trophy,
              color: "text-emerald-400",
              title: "Playing XI + Impact Sub",
              desc: "Lock your 11, Captain, Vice-Captain & Impact Player from your auctioned squad.",
            },
            {
              icon: Flame,
              color: "text-rose-400",
              title: "Savage Cricket Roast",
              desc: "Deterministic 100-point squad engine + AI commentary in Friendly, Savage, or No Mercy mode.",
            },
          ].map((item) => (
            <Card key={item.title} className="bg-slate-900/60 border-white/10">
              <CardContent className="p-5 space-y-2">
                <item.icon className={`h-6 w-6 ${item.color}`} />
                <h3 className="font-bold text-white">{item.title}</h3>
                <p className="text-xs leading-relaxed text-slate-400">
                  {item.desc}
                </p>
              </CardContent>
            </Card>
          ))}
        </section>
      </main>
    </div>
  );
}
