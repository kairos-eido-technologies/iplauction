"use client";

import { useState } from "react";
import {
  Check,
  Copy,
  Eye,
  Lock,
  Play,
  Share2,
  Shield,
  Sparkles,
  Unlock,
  Upload,
  UserX,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { FranchiseBadge } from "@/components/franchise-badge";
import { FRANCHISE_MAP, ROOM_THEMES, TIMER_OPTIONS } from "@/lib/constants";
import { formatCurrencyLakhs } from "@/lib/format";
import type {
  BidIncrementMode,
  PublicRoomSnapshot,
  RoomMember,
  RoomThemeId,
} from "@/types/auction";

interface WaitingLobbyProps {
  snapshot: PublicRoomSnapshot;
  me: RoomMember;
  onHostAction: (payload: Record<string, unknown>) => Promise<void>;
  onSwitchFranchise: () => void;
}

export function WaitingLobby({
  snapshot,
  me,
  onHostAction,
  onSwitchFranchise,
}: WaitingLobbyProps) {
  const [copied, setCopied] = useState(false);
  const [csvOpen, setCsvOpen] = useState(false);
  const [csvText, setCsvText] = useState(
    "name,country,role,batting_style,bowling_style,base_price_lakhs,matches,runs,batting_avg,strike_rate,wickets,economy\nSanju Demo,India,WK,Right-hand bat,None,100,120,3400,31.2,141.5,,"
  );
  const [busy, setBusy] = useState(false);

  const shareUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/room/${snapshot.room.code}`
      : `/room/${snapshot.room.code}`;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(
    `Join my private IPL Auction room "${snapshot.room.name}"! Code: ${snapshot.room.code}\n${shareUrl}`
  )}`;

  const activeMembers = snapshot.members.filter((m) => !m.isKicked);
  const owners = activeMembers.filter((m) => m.role === "player");
  const spectators = activeMembers.filter((m) => m.role === "spectator");

  const runAction = async (payload: Record<string, unknown>) => {
    setBusy(true);
    try {
      await onHostAction(payload);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Invite & Room Banner */}
      <Card className="border-amber-400/25 bg-slate-900/80">
        <CardContent className="p-5 sm:p-6 flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="gold">
                {snapshot.room.status === "ready"
                  ? "AUCTION READY"
                  : "WAITING FOR PARTICIPANTS"}
              </Badge>
              <Badge variant="muted">
                {snapshot.lots.length} Players in Pool
              </Badge>
              <Badge variant="sky">
                Purse {formatCurrencyLakhs(snapshot.settings.startingPurseLakhs)}
              </Badge>
            </div>
            <h2 className="text-2xl font-black text-white sm:text-3xl">
              {snapshot.room.name}
            </h2>
            <p className="text-sm text-slate-300">
              Room Code:{" "}
              <span className="font-mono text-base font-black tracking-widest text-amber-400">
                {snapshot.room.code}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              variant="secondary"
              size="sm"
              onClick={copyLink}
              className="gap-1.5"
            >
              {copied ? (
                <Check className="h-4 w-4 text-emerald-400" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
              {copied ? "Link Copied!" : "Copy Invite Link"}
            </Button>
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 transition"
            >
              <Share2 className="h-4 w-4" />
              WhatsApp Invite
            </a>
            {me.isHost && (
              <Button
                size="lg"
                disabled={busy || owners.length === 0}
                onClick={() => runAction({ action: "start_auction" })}
                className="gap-2"
              >
                <Play className="h-4 w-4 fill-current" />
                Start Auction
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Participants & Franchises */}
        <div className="lg:col-span-7 space-y-6">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="flex items-center gap-2">
                <Users className="h-5 w-5 text-amber-400" />
                Franchise Owners ({owners.length})
              </CardTitle>
              <Button
                variant="outline"
                size="sm"
                onClick={onSwitchFranchise}
              >
                Change Team / Role
              </Button>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-2">
              {snapshot.settings.enabledFranchises.map((code) => {
                const owner = owners.find((o) => o.franchiseCode === code);
                const franchise = FRANCHISE_MAP[code];
                return (
                  <div
                    key={code}
                    className={`flex items-center justify-between rounded-xl border p-3 ${
                      owner
                        ? "border-white/15 bg-slate-950/70"
                        : "border-dashed border-white/10 bg-slate-950/30 opacity-65"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FranchiseBadge code={code} size="sm" />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold text-white">
                          {franchise.name}
                        </div>
                        {owner ? (
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <Badge variant="emerald" className="px-1.5 py-0 text-[10px]">
                              PLAYER
                            </Badge>
                            <span className="truncate text-xs text-slate-200 font-semibold">
                              {owner.displayName}
                              {owner.isHost ? " (Host)" : ""}
                            </span>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-500">
                            Open slot
                          </span>
                        )}
                      </div>
                    </div>
                    {me.isHost && owner && !owner.isHost && (
                      <button
                        type="button"
                        onClick={() =>
                          runAction({ action: "kick_member", memberId: owner.id })
                        }
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300 cursor-pointer"
                        title="Remove participant"
                      >
                        <UserX className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                );
              })}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Eye className="h-4 w-4 text-sky-400" />
                Spectators ({spectators.length})
              </CardTitle>
            </CardHeader>
            <CardContent>
              {spectators.length === 0 ? (
                <p className="text-xs text-slate-400">
                  No spectators in the room yet.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {spectators.map((s) => (
                    <div
                      key={s.id}
                      className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-slate-950/60 px-3 py-1 text-xs"
                    >
                      <Badge variant="sky" className="px-1.5 py-0 text-[10px]">
                        SPECTATOR
                      </Badge>
                      <span className="font-semibold text-white">
                        {s.displayName}
                        {s.isHost ? " (Host)" : ""}
                      </span>
                      {me.isHost && !s.isHost && (
                        <button
                          type="button"
                          onClick={() =>
                            runAction({ action: "kick_member", memberId: s.id })
                          }
                          className="text-slate-400 hover:text-rose-400 cursor-pointer"
                          title="Remove spectator"
                        >
                          <UserX className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Host Pre-Auction Settings & Room Summary */}
        <div className="lg:col-span-5 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Shield className="h-5 w-5 text-emerald-400" />
                {me.isHost ? "Host Controls & Room Setup" : "Room Rules"}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-xl bg-slate-950/60 p-3 border border-white/10">
                  <div className="text-slate-400">Squad Size</div>
                  <div className="mt-0.5 font-bold text-white">
                    {snapshot.settings.minSquadSize} –{" "}
                    {snapshot.settings.maxSquadSize} Players
                  </div>
                </div>
                <div className="rounded-xl bg-slate-950/60 p-3 border border-white/10">
                  <div className="text-slate-400">Overseas Limit</div>
                  <div className="mt-0.5 font-bold text-white">
                    Max {snapshot.settings.maxOverseas} Overseas
                  </div>
                </div>
                <div className="rounded-xl bg-slate-950/60 p-3 border border-white/10 col-span-2">
                  <div className="text-slate-400">Trade Cards per Team</div>
                  <div className="mt-0.5 font-bold text-amber-300">
                    {snapshot.settings.tradeCardsPerTeam ?? 3} Cards (3m Pinned Chat Trades — Bought &amp; Retained)
                  </div>
                </div>
              </div>

              {me.isHost ? (
                <>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Timer Duration ({snapshot.settings.timerDurationSec}s)
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {TIMER_OPTIONS.map((sec) => (
                        <Button
                          key={sec}
                          type="button"
                          size="sm"
                          variant={
                            snapshot.settings.timerDurationSec === sec
                              ? "default"
                              : "outline"
                          }
                          onClick={() =>
                            runAction({
                              action: "set_timer",
                              timerDurationSec: sec,
                            })
                          }
                        >
                          {sec}s
                        </Button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Bid Increment
                    </label>
                    <select
                      value={snapshot.settings.bidIncrementMode}
                      onChange={(e) =>
                        runAction({
                          action: "set_increment",
                          bidIncrementMode: e.target.value as BidIncrementMode,
                        })
                      }
                      className="h-10 w-full rounded-xl border border-white/15 bg-slate-950/80 px-3 text-xs font-semibold text-white"
                    >
                      <option value="ipl_tiered">IPL Tiered (5L/10L/20L/25L)</option>
                      <option value="fixed_25l">Fixed ₹25 Lakh</option>
                      <option value="fixed_50l">Fixed ₹50 Lakh</option>
                      <option value="fixed_100l">Fixed ₹1 Crore</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Trade Cards per Team ({snapshot.settings.tradeCardsPerTeam ?? 3})
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {[0, 3, 4, 5].map((cnt) => (
                        <Button
                          key={cnt}
                          type="button"
                          size="sm"
                          variant={
                            (snapshot.settings.tradeCardsPerTeam ?? 3) === cnt
                              ? "default"
                              : "outline"
                          }
                          onClick={() =>
                            runAction({
                              action: "set_trade_cards",
                              tradeCardsPerTeam: cnt,
                            })
                          }
                        >
                          {cnt === 0 ? "Off" : `${cnt} Cards`}
                        </Button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Room Color Theme
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {Object.values(ROOM_THEMES).map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() =>
                            runAction({
                              action: "set_theme",
                              themeId: t.id as RoomThemeId,
                            })
                          }
                          className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-xs font-semibold cursor-pointer ${
                            snapshot.room.themeId === t.id
                              ? "border-amber-400 bg-amber-400/15 text-white"
                              : "border-white/10 bg-slate-950/60 text-slate-300"
                          }`}
                        >
                          <span
                            className="h-3 w-3 rounded-full shrink-0"
                            style={{ backgroundColor: t.accentPrimary }}
                          />
                          <span className="truncate">{t.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        runAction({
                          action: "toggle_entry_lock",
                          locked: !snapshot.room.isEntryLocked,
                        })
                      }
                      className="gap-1.5"
                    >
                      {snapshot.room.isEntryLocked ? (
                        <Unlock className="h-3.5 w-3.5" />
                      ) : (
                        <Lock className="h-3.5 w-3.5" />
                      )}
                      {snapshot.room.isEntryLocked ? "Unlock Entry" : "Lock Entry"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setCsvOpen((v) => !v)}
                      className="gap-1.5"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Import CSV Players
                    </Button>
                  </div>

                  {csvOpen && (
                    <div className="space-y-2 rounded-xl border border-white/10 bg-slate-950/70 p-3">
                      <p className="text-[11px] text-slate-400">
                        Paste CSV rows (Cricsheet or custom stats) to append
                        players to this room&apos;s pool:
                      </p>
                      <textarea
                        value={csvText}
                        onChange={(e) => setCsvText(e.target.value)}
                        rows={4}
                        className="w-full rounded-lg border border-white/10 bg-slate-900 p-2 font-mono text-[11px] text-slate-200"
                      />
                      <Button
                        type="button"
                        size="sm"
                        onClick={async () => {
                          await runAction({ action: "import_csv", csvText });
                          setCsvOpen(false);
                        }}
                      >
                        Import into Pool
                      </Button>
                    </div>
                  )}
                </>
              ) : (
                <div className="rounded-xl border border-amber-400/20 bg-amber-400/10 p-3.5 text-xs text-amber-200 flex items-center gap-2.5">
                  <Sparkles className="h-4 w-4 shrink-0" />
                  Waiting for the host to start the auction. You can chat with
                  everyone while friends join!
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
