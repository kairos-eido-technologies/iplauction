"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeftRight,
  Gavel,
  History,
  Home,
  Layers,
  MessageSquare,
  Palette,
  Shield,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { FranchiseBadge } from "@/components/franchise-badge";
import { JoinScreen } from "@/components/room/join-screen";
import { WaitingLobby } from "@/components/room/waiting-lobby";
import { LiveAuctionStage } from "@/components/room/live-auction-stage";
import { ChatPanel } from "@/components/room/chat-panel";
import { HistoryPanel } from "@/components/room/history-panel";
import { SquadsPanel } from "@/components/room/squads-panel";
import { PlayingXIPanel } from "@/components/room/playing-xi-panel";
import { LeaderboardPanel } from "@/components/room/leaderboard-panel";
import { UpcomingPanel } from "@/components/room/upcoming-panel";
import { TradeComposerModal } from "@/components/room/trade-composer-modal";
import { TradeDeskDrawer } from "@/components/room/trade-desk-drawer";
import { ROOM_THEMES } from "@/lib/constants";
import {
  getStoredParticipantToken,
  setStoredParticipantToken,
} from "@/lib/client-session";
import { getSupabaseBrowser } from "@/lib/supabase/client";
import type {
  FranchiseCode,
  PublicRoomSnapshot,
  RoastLevel,
  RoomMember,
  RoomSyncDelta,
  RoomThemeId,
} from "@/types/auction";

type RoomTab = "stage" | "upcoming" | "squads" | "history" | "xi" | "leaderboard";

export function RoomShell({ code }: { code: string }) {
  const upperCode = code.toUpperCase();
  const [snapshot, setSnapshot] = useState<PublicRoomSnapshot | null>(null);
  const [me, setMe] = useState<RoomMember | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [connected, setConnected] = useState(false);
  const [activeTab, setActiveTab] = useState<RoomTab>("stage");
  const [switchingRole, setSwitchingRole] = useState(false);
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [readChatCount, setReadChatCount] = useState(0);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [themeDropdownOpen, setThemeDropdownOpen] = useState(false);
  const [tradeDeskOpen, setTradeDeskOpen] = useState(false);
  const [tradeModalOpts, setTradeModalOpts] = useState<{
    targetFranchise?: FranchiseCode | null;
    requestPlayerId?: string | null;
    offerPlayerId?: string | null;
  } | null>(null);

  const prevStatusRef = useRef<string | null>(null);
  const prevEvalCountRef = useRef<number>(0);
  const latestVersionRef = useRef<number>(0);
  const latestUpdatedAtMsRef = useRef<number>(0);
  const snapshotRef = useRef<PublicRoomSnapshot | null>(null);
  const pollAbortRef = useRef<AbortController | null>(null);
  const realtimeSubscribedRef = useRef<boolean>(false);

  const adjustSnapshotClock = useCallback(
    (snap: PublicRoomSnapshot, rttMs: number): PublicRoomSnapshot => {
      if (rttMs <= 0 || rttMs > 4000) return snap;
      const srvMs = new Date(snap.serverNow).getTime();
      if (Number.isNaN(srvMs)) return snap;
      return {
        ...snap,
        serverNow: new Date(srvMs + Math.round(rttMs / 2)).toISOString(),
      };
    },
    []
  );

  const handleStateTransitions = useCallback((next: PublicRoomSnapshot) => {
    if (
      prevStatusRef.current &&
      prevStatusRef.current !== next.room.status
    ) {
      if (next.room.status === "in_progress") setActiveTab("stage");
      if (next.room.status === "completed") setActiveTab("xi");
    }
    prevStatusRef.current = next.room.status;

    if (next.evaluations.length > 0 && prevEvalCountRef.current === 0) {
      setActiveTab("leaderboard");
    }
    prevEvalCountRef.current = next.evaluations.length;
  }, []);

  const applySnapshot = useCallback(
    (next: PublicRoomSnapshot, force = false) => {
      const nextUpdatedMs = new Date(next.room.updatedAt).getTime() || 0;
      if (!force && snapshotRef.current) {
        if (next.auction.version < latestVersionRef.current) return;
        if (
          next.auction.version === latestVersionRef.current &&
          nextUpdatedMs < latestUpdatedAtMsRef.current
        ) {
          return;
        }
      }

      latestVersionRef.current = next.auction.version;
      latestUpdatedAtMsRef.current = nextUpdatedMs;
      snapshotRef.current = next;
      setSnapshot(next);
      setMe((prev) =>
        prev
          ? next.members.find((m) => m.id === prev.id) ?? prev
          : prev
      );
      handleStateTransitions(next);
    },
    [handleStateTransitions]
  );

  const fetchSnapshot = useCallback(
    async (explicitToken?: string | null) => {
      pollAbortRef.current?.abort();
      const controller = new AbortController();
      pollAbortRef.current = controller;

      const tok = explicitToken ?? getStoredParticipantToken(upperCode);
      const headers: Record<string, string> = {};
      if (tok) headers["x-participant-token"] = tok;

      const curSnap = snapshotRef.current;
      const query =
        !explicitToken && curSnap
          ? `?sinceVersion=${latestVersionRef.current}&sinceUpdatedAt=${encodeURIComponent(
              curSnap.room.updatedAt
            )}`
          : "";

      const t0 = Date.now();
      try {
        const res = await fetch(`/api/rooms/${upperCode}${query}`, {
          headers,
          cache: "no-store",
          signal: controller.signal,
        });
        const rttMs = Date.now() - t0;
        if (res.status === 404) {
          setNotFound(true);
          setLoading(false);
          return;
        }
        if (!res.ok) return;
        const data = await res.json();
        if (data.unchanged) {
          setConnected(true);
          return;
        }
        const adjusted = adjustSnapshotClock(data.snapshot, rttMs);
        applySnapshot(adjusted, Boolean(explicitToken));
        if (data.me) setMe(data.me);
        setConnected(true);
        if (tok) setToken(tok);
        setLoading(false);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
      }
    },
    [upperCode, adjustSnapshotClock, applySnapshot]
  );

  const applyDelta = useCallback(
    (delta: RoomSyncDelta) => {
      const deltaUpdatedMs = new Date(delta.updatedAt).getTime() || 0;
      if (delta.version < latestVersionRef.current) return;
      if (
        delta.version === latestVersionRef.current &&
        deltaUpdatedMs <= latestUpdatedAtMsRef.current
      ) {
        return;
      }

      const prev = snapshotRef.current;
      if (!prev) {
        void fetchSnapshot();
        return;
      }

      if (delta.scope === "full") {
        // Snap active stage & timer immediately, then fetch full room state
        const quickSnap: PublicRoomSnapshot = {
          ...prev,
          room: {
            ...prev.room,
            status: delta.roomStatus,
            updatedAt: delta.updatedAt,
          },
          auction: delta.auction,
          serverNow: delta.serverNow,
        };
        applySnapshot(quickSnap);
        void fetchSnapshot();
        return;
      }

      const hadVersionGap = delta.version > prev.auction.version + 1;

      let nextLots = prev.lots;
      if (delta.changedLots && delta.changedLots.length > 0) {
        const lotPatchMap = new Map(delta.changedLots.map((l) => [l.id, l]));
        nextLots = prev.lots.map((l) => lotPatchMap.get(l.id) ?? l);
      }

      let nextBids = prev.bids;
      if (delta.latestBids && delta.latestBids.length > 0) {
        const seen = new Set(prev.bids.map((b) => b.id));
        const additions = delta.latestBids.filter((b) => !seen.has(b.id));
        if (additions.length > 0) {
          nextBids = [...additions, ...prev.bids].slice(0, 300);
        }
      }

      let nextSquads = prev.squads;
      if (
        delta.latestSquadEntry &&
        !prev.squads.some((s) => s.id === delta.latestSquadEntry!.id)
      ) {
        nextSquads = [...prev.squads, delta.latestSquadEntry];
      }

      let nextChats = prev.chatMessages;
      if (delta.latestChats && delta.latestChats.length > 0) {
        const seen = new Set(prev.chatMessages.map((c) => c.id));
        const additions = delta.latestChats.filter((c) => !seen.has(c.id));
        if (additions.length > 0) {
          nextChats = [...prev.chatMessages, ...additions].slice(-400);
        }
      }

      let nextEvents = prev.events;
      if (delta.latestEvents && delta.latestEvents.length > 0) {
        const seen = new Set(prev.events.map((e) => e.id));
        const additions = delta.latestEvents.filter((e) => !seen.has(e.id));
        if (additions.length > 0) {
          nextEvents = [...additions, ...prev.events].slice(0, 250);
        }
      }

      const merged: PublicRoomSnapshot = {
        ...prev,
        room: {
          ...prev.room,
          status: delta.roomStatus,
          updatedAt: delta.updatedAt,
        },
        auction: delta.auction,
        members: delta.members ?? prev.members,
        lots: nextLots,
        bids: nextBids,
        squads: nextSquads,
        chatMessages: nextChats,
        events: nextEvents,
        serverNow: delta.serverNow,
      };

      applySnapshot(merged);

      if (hadVersionGap) {
        void fetchSnapshot();
      }
    },
    [applySnapshot, fetchSnapshot]
  );

  // Initial load & token hydration
  useEffect(() => {
    let active = true;
    const tok = getStoredParticipantToken(upperCode);
    const headers: Record<string, string> = {};
    if (tok) headers["x-participant-token"] = tok;

    const t0 = Date.now();
    fetch(`/api/rooms/${upperCode}`, { headers, cache: "no-store" })
      .then(async (res) => {
        if (!active) return;
        const rttMs = Date.now() - t0;
        if (res.status === 404) {
          setNotFound(true);
          setLoading(false);
          return;
        }
        if (!res.ok) return;
        const data = await res.json();
        if (!active) return;
        applySnapshot(adjustSnapshotClock(data.snapshot, rttMs), true);
        setMe(data.me ?? null);
        setConnected(true);
        if (tok) setToken(tok);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [upperCode, adjustSnapshotClock, applySnapshot]);

  // Real-time sync: Supabase Realtime Broadcast (+ fallback poll) in cloud, SSE locally
  useEffect(() => {
    let es: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let closed = false;

    const supabase = getSupabaseBrowser();

    if (supabase) {
      // Cloud mode (Vercel + Supabase): apply Realtime delta broadcasts directly (0-hop)
      const channel = supabase
        .channel(`room:${upperCode}`)
        .on("broadcast", { event: "room_sync" }, (msg) => {
          const payload = (msg as { payload?: RoomSyncDelta })?.payload;
          if (payload && payload.auction) {
            applyDelta(payload);
          } else {
            void fetchSnapshot();
          }
        })
        .subscribe((status) => {
          if (status === "SUBSCRIBED") {
            realtimeSubscribedRef.current = true;
            setConnected(true);
          } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
            realtimeSubscribedRef.current = false;
          }
        });

      pollTimer = setInterval(() => {
        if (document.visibilityState === "visible") {
          void fetchSnapshot();
        }
      }, 3500);

      const onVisibility = () => {
        if (document.visibilityState === "visible") {
          void fetchSnapshot();
        }
      };
      document.addEventListener("visibilitychange", onVisibility);

      return () => {
        closed = true;
        realtimeSubscribedRef.current = false;
        if (pollTimer) clearInterval(pollTimer);
        document.removeEventListener("visibilitychange", onVisibility);
        supabase.removeChannel(channel);
      };
    }

    // Local dev mode without Supabase: use SSE stream
    const connectSSE = () => {
      if (closed) return;
      es = new EventSource(`/api/rooms/${upperCode}/stream`);

      es.addEventListener("snapshot", (event) => {
        try {
          const next = JSON.parse((event as MessageEvent).data) as PublicRoomSnapshot;
          applySnapshot(next);
          setConnected(true);
          const tok = getStoredParticipantToken(upperCode);
          if (tok) {
            setMe((prevMe) => {
              if (!prevMe) return null;
              return next.members.find((m) => m.id === prevMe.id) ?? prevMe;
            });
          }
        } catch {
          // ignore parse error
        }
      });

      es.addEventListener("error", () => {
        setConnected(false);
        es?.close();
        if (!closed) {
          reconnectTimer = setTimeout(() => {
            void fetchSnapshot();
            connectSSE();
          }, 2500);
        }
      });
    };

    connectSSE();

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void fetchSnapshot();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      closed = true;
      es?.close();
      if (reconnectTimer) clearTimeout(reconnectTimer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [upperCode, fetchSnapshot, applySnapshot, applyDelta]);

  const authedFetch = useCallback(
    async (path: string, body?: Record<string, unknown>) => {
      pollAbortRef.current?.abort();
      const tok = token ?? getStoredParticipantToken(upperCode);
      const t0 = Date.now();
      const res = await fetch(path, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(tok ? { "x-participant-token": tok } : {}),
        },
        body: body ? JSON.stringify(body) : "{}",
      });
      const rttMs = Date.now() - t0;
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Action failed");
      }
      if (data.snapshot) {
        pollAbortRef.current?.abort();
        applySnapshot(adjustSnapshotClock(data.snapshot, rttMs));
      } else if (data.delta) {
        pollAbortRef.current?.abort();
        const delta = data.delta as RoomSyncDelta;
        const srvMs = new Date(delta.serverNow).getTime();
        const adjustedDelta =
          rttMs > 0 && rttMs <= 4000 && !Number.isNaN(srvMs)
            ? {
                ...delta,
                serverNow: new Date(srvMs + Math.round(rttMs / 2)).toISOString(),
              }
            : delta;
        applyDelta(adjustedDelta);
      }
      return data;
    },
    [token, upperCode, applySnapshot, applyDelta, adjustSnapshotClock]
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-[#060A1B] flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-amber-400 border-t-transparent mx-auto" />
          <p className="text-sm font-semibold text-slate-300">
            Entering Auction Room {upperCode}...
          </p>
        </div>
      </div>
    );
  }

  if (notFound || !snapshot) {
    return (
      <div className="min-h-screen bg-[#060A1B] flex items-center justify-center px-4">
        <div className="max-w-md text-center space-y-4 rounded-2xl border border-white/10 bg-slate-900/80 p-8">
          <h1 className="text-2xl font-black text-white">Room Not Found</h1>
          <p className="text-sm text-slate-400">
            Room <span className="font-mono text-amber-400">{upperCode}</span>{" "}
            does not exist or has expired.
          </p>
          <Link href="/">
            <Button>Back to Home</Button>
          </Link>
        </div>
      </div>
    );
  }

  const theme = ROOM_THEMES[snapshot.room.themeId];

  // Show Join Screen if not yet a member or kicked or switching franchise in lobby
  if (!me || me.isKicked || switchingRole) {
    return (
      <div
        className="min-h-screen text-slate-100"
        style={{
          background: `radial-gradient(circle at top, ${theme.bgSecondary}, ${theme.bgPrimary})`,
        }}
      >
        <header className="border-b border-white/10 bg-slate-950/60 backdrop-blur-md">
          <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
            <Link
              href="/"
              className="inline-flex items-center gap-2 text-sm font-bold text-white"
            >
              <Home className="h-4 w-4 text-amber-400" />
              Kairos IPL
            </Link>
            {switchingRole && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setSwitchingRole(false)}
              >
                Cancel
              </Button>
            )}
          </div>
        </header>
        {me?.isKicked ? (
          <div className="mx-auto max-w-md px-4 py-16 text-center space-y-3">
            <h2 className="text-2xl font-black text-rose-400">
              Removed from Room
            </h2>
            <p className="text-sm text-slate-300">
              You were removed from this auction room by the host.
            </p>
            <Link href="/">
              <Button>Return Home</Button>
            </Link>
          </div>
        ) : (
          <JoinScreen
            snapshot={snapshot}
            onJoined={(nextSnap, newTok) => {
              setStoredParticipantToken(upperCode, newTok);
              setToken(newTok);
              applySnapshot(nextSnap, true);
              setSwitchingRole(false);
              fetchSnapshot(newTok);
            }}
          />
        )}
      </div>
    );
  }

  const isLobby =
    snapshot.room.status === "waiting" || snapshot.room.status === "ready";

  const openTrades = (snapshot.trades ?? []).filter((t) => t.status === "open");
  const actionableTradeCount = openTrades.filter(
    (t) =>
      me.role === "player" &&
      Boolean(me.franchiseCode) &&
      me.id !== t.proposerMemberId &&
      (!t.targetFranchise || t.targetFranchise === me.franchiseCode)
  ).length;
  const showTradeDeskButton =
    (snapshot.settings.tradeCardsPerTeam ?? 3) > 0 ||
    (snapshot.trades ?? []).length > 0;

  const tabs: Array<{ id: RoomTab; label: string; icon: typeof Gavel }> = [
    {
      id: "stage",
      label: isLobby ? "Lobby" : "Live Auction",
      icon: Gavel,
    },
    { id: "upcoming", label: "Upcoming Sets", icon: Layers },
    { id: "squads", label: "Squads", icon: Users },
    { id: "history", label: "History", icon: History },
    { id: "xi", label: "Playing XI", icon: Shield },
    { id: "leaderboard", label: "AI Rankings", icon: Trophy },
  ];

  return (
    <div
      className="min-h-screen text-slate-100 transition-colors duration-300"
      style={{
        background: `radial-gradient(circle at 18% 0%, ${theme.bgSecondary} 0%, ${theme.bgPrimary} 72%)`,
      }}
    >
      {/* Top Broadcast Header */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-slate-950/75 backdrop-blur-lg">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2.5 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link
              href="/"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-400 text-slate-950 font-black"
              title="Home"
            >
              <Gavel className="h-4 w-4" />
            </Link>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-sm font-black text-white sm:text-base">
                  {snapshot.room.name}
                </h1>
                <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 font-mono text-[11px] font-bold text-amber-300">
                  {snapshot.room.code}
                </span>
              </div>
              <div className="flex items-center gap-2 text-[11px] text-slate-400">
                <span className="inline-flex items-center gap-1">
                  {connected ? (
                    <Wifi className="h-3 w-3 text-emerald-400" />
                  ) : (
                    <WifiOff className="h-3 w-3 text-rose-400" />
                  )}
                  {connected ? "Live Sync" : "Reconnecting..."}
                </span>
                <span>•</span>
                <span className="uppercase font-semibold text-slate-300">
                  {snapshot.room.status.replace("_", " ")}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Participant Identity Pill */}
            <div className="hidden sm:flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-2.5 py-1">
              {me.franchiseCode && (
                <FranchiseBadge code={me.franchiseCode} size="xs" />
              )}
              <span className="text-xs font-bold text-white">
                {me.displayName}
              </span>
              <Badge
                variant={me.role === "player" ? "emerald" : "sky"}
                className="px-1.5 py-0 text-[10px]"
              >
                {me.role === "player" ? "PLAYER" : "SPECTATOR"}
              </Badge>
            </div>

            {/* Host Theme Quick Switcher */}
            {me.isHost && (
              <div className="relative">
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={() => setThemeDropdownOpen((v) => !v)}
                  title="Change Room Theme"
                >
                  <Palette className="h-4 w-4 text-amber-300" />
                </Button>
                {themeDropdownOpen && (
                  <div className="absolute right-0 mt-2 w-48 rounded-xl border border-white/15 bg-slate-950 p-1.5 shadow-2xl z-50">
                    {Object.values(ROOM_THEMES).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={async () => {
                          await authedFetch(`/api/rooms/${upperCode}/host`, {
                            action: "set_theme",
                            themeId: t.id as RoomThemeId,
                          });
                          setThemeDropdownOpen(false);
                        }}
                        className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold cursor-pointer ${
                          snapshot.room.themeId === t.id
                            ? "bg-amber-400/20 text-amber-300"
                            : "text-slate-200 hover:bg-white/10"
                        }`}
                      >
                        <span
                          className="h-3 w-3 rounded-full"
                          style={{ backgroundColor: t.accentPrimary }}
                        />
                        {t.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Header Trade Desk */}
            {showTradeDeskButton && (
              <Button
                type="button"
                size="sm"
                variant={actionableTradeCount > 0 ? "default" : "secondary"}
                onClick={() => setTradeDeskOpen(true)}
                className={`relative gap-1.5 ${
                  actionableTradeCount > 0
                    ? "bg-amber-400 text-slate-950 hover:bg-amber-300 font-black"
                    : "border border-white/15"
                }`}
                title="Open Trade Desk"
              >
                <ArrowLeftRight className="h-4 w-4" />
                <span className="hidden sm:inline">Trade Desk</span>
                {openTrades.length > 0 && (
                  <span
                    className={`flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-black ${
                      actionableTradeCount > 0
                        ? "bg-slate-950 text-amber-300"
                        : "bg-amber-400 text-slate-950"
                    }`}
                  >
                    {openTrades.length}
                  </span>
                )}
              </Button>
            )}

            <Button
              size="icon"
              variant="ghost"
              onClick={() => setSoundEnabled((s) => !s)}
              title={soundEnabled ? "Mute sounds" : "Enable sounds"}
            >
              {soundEnabled ? (
                <Volume2 className="h-4 w-4 text-slate-200" />
              ) : (
                <VolumeX className="h-4 w-4 text-slate-500" />
              )}
            </Button>

            {/* Mobile Chat Toggle */}
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setMobileChatOpen(true);
                setReadChatCount(snapshot.chatMessages.length);
              }}
              className="lg:hidden relative gap-1.5"
            >
              <MessageSquare className="h-4 w-4" />
              <span className="hidden xs:inline">Chat</span>
              {!mobileChatOpen &&
                snapshot.chatMessages.length > readChatCount && (
                  <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-black text-white">
                    {snapshot.chatMessages.length - readChatCount}
                  </span>
                )}
            </Button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="mx-auto flex max-w-7xl items-center gap-1 overflow-x-auto px-3 pb-2 sm:px-6">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                  active
                    ? "bg-amber-400 text-slate-950 shadow"
                    : "text-slate-300 hover:bg-white/10 hover:text-white"
                }`}
              >
                <tab.icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content + Desktop Side Chat */}
      <main className="mx-auto max-w-7xl px-3 py-5 sm:px-6">
        <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
          <div className="lg:col-span-8 min-w-0">
            {activeTab === "stage" &&
              (isLobby ? (
                <WaitingLobby
                  snapshot={snapshot}
                  me={me}
                  onHostAction={(p) =>
                    authedFetch(`/api/rooms/${upperCode}/host`, p)
                  }
                  onSwitchFranchise={() => setSwitchingRole(true)}
                />
              ) : (
                <LiveAuctionStage
                  snapshot={snapshot}
                  me={me}
                  soundEnabled={soundEnabled}
                  onBid={() =>
                    authedFetch(`/api/rooms/${upperCode}/bid`, {
                      expectedLotIndex: snapshot.auction.currentLotIndex,
                    })
                  }
                  onPass={() => authedFetch(`/api/rooms/${upperCode}/pass`)}
                  onHostAction={(p) =>
                    authedFetch(`/api/rooms/${upperCode}/host`, p)
                  }
                  onTick={() =>
                    authedFetch(`/api/rooms/${upperCode}/tick`, {
                      expectedVersion: snapshot.auction.version,
                      expectedUpdatedAt: snapshot.room.updatedAt,
                    })
                  }
                  onOpenTradeModal={(opts) => setTradeModalOpts(opts ?? {})}
                />
              ))}

            {activeTab === "upcoming" && (
              <UpcomingPanel snapshot={snapshot} />
            )}

            {activeTab === "squads" && (
              <SquadsPanel
                snapshot={snapshot}
                me={me}
                onOpenTradeModal={(opts) => setTradeModalOpts(opts ?? {})}
              />
            )}

            {activeTab === "history" && (
              <HistoryPanel
                snapshot={snapshot}
                me={me}
                onHostAction={(p) =>
                  authedFetch(`/api/rooms/${upperCode}/host`, p)
                }
              />
            )}

            {activeTab === "xi" && (
              <PlayingXIPanel
                snapshot={snapshot}
                me={me}
                onSubmitXI={(p) =>
                  authedFetch(`/api/rooms/${upperCode}/playing-xi`, p)
                }
              />
            )}

            {activeTab === "leaderboard" && (
              <LeaderboardPanel
                snapshot={snapshot}
                me={me}
                onGenerateEvaluations={(roastLevel: RoastLevel) =>
                  authedFetch(`/api/rooms/${upperCode}/evaluate`, {
                    roastLevel,
                  })
                }
              />
            )}
          </div>

          {/* Desktop Persistent Live Chat */}
          <aside className="hidden lg:block lg:col-span-4 sticky top-28 h-[calc(100vh-8.5rem)]">
            <ChatPanel
              snapshot={snapshot}
              me={me}
              onSendChat={(p) => authedFetch(`/api/rooms/${upperCode}/chat`, p)}
              onDeleteMessage={
                me.isHost
                  ? (messageId) =>
                      authedFetch(`/api/rooms/${upperCode}/host`, {
                        action: "delete_chat",
                        messageId,
                      })
                  : undefined
              }
            />
          </aside>
        </div>
      </main>

      {/* Mobile Slide-Over Chat Drawer */}
      {mobileChatOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm lg:hidden flex flex-col justify-end">
          <div className="h-[78vh] rounded-t-3xl bg-slate-950 border-t border-white/15 p-3 flex flex-col">
            <div className="flex items-center justify-between pb-2 px-1">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Room Chat & GIFs
              </span>
              <button
                type="button"
                onClick={() => {
                  setMobileChatOpen(false);
                  setReadChatCount(snapshot.chatMessages.length);
                }}
                className="rounded-full bg-white/10 p-1.5 text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0">
              <ChatPanel
                snapshot={snapshot}
                me={me}
                onSendChat={(p) =>
                  authedFetch(`/api/rooms/${upperCode}/chat`, p)
                }
                onDeleteMessage={
                  me.isHost
                    ? (messageId) =>
                        authedFetch(`/api/rooms/${upperCode}/host`, {
                          action: "delete_chat",
                          messageId,
                        })
                    : undefined
                }
              />
            </div>
          </div>
        </div>
      )}

      {/* Header Trade Desk Drawer */}
      <TradeDeskDrawer
        open={tradeDeskOpen}
        onClose={() => setTradeDeskOpen(false)}
        snapshot={snapshot}
        me={me}
        onOpenTradeModal={() => setTradeModalOpts({})}
        onRespondTrade={(p) => authedFetch(`/api/rooms/${upperCode}/trade`, p)}
      />

      {/* Trade Composer Modal */}
      {tradeModalOpts !== null && (
        <TradeComposerModal
          snapshot={snapshot}
          me={me}
          initialTargetFranchise={tradeModalOpts.targetFranchise ?? null}
          initialRequestPlayerId={tradeModalOpts.requestPlayerId ?? null}
          initialOfferPlayerId={tradeModalOpts.offerPlayerId ?? null}
          onClose={() => setTradeModalOpts(null)}
          onProposeTrade={(p) => authedFetch(`/api/rooms/${upperCode}/trade`, p)}
        />
      )}
    </div>
  );
}
