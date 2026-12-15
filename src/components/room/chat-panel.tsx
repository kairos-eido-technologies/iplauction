"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  Clock,
  Image as ImageIcon,
  Pin,
  Send,
  Smile,
  Ticket,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { FranchiseBadge } from "@/components/franchise-badge";
import { FRANCHISE_MAP } from "@/lib/constants";
import { formatCurrencyLakhs, getInitials } from "@/lib/format";
import type {
  ChatMessage,
  Player,
  PublicRoomSnapshot,
  RoomMember,
  TradeProposal,
} from "@/types/auction";

interface ChatPanelProps {
  snapshot: PublicRoomSnapshot;
  me: RoomMember | null;
  onSendChat: (payload: {
    messageType: "text" | "gif" | "reaction";
    content: string;
    gifUrl?: string | null;
  }) => Promise<void>;
  onDeleteMessage?: (messageId: string) => Promise<void>;
  onOpenTradeModal?: () => void;
  onRespondTrade?: (payload: {
    action: "respond";
    tradeId: string;
    decision: "accept" | "decline" | "cancel";
  }) => Promise<void>;
}

const QUICK_EMOJIS = ["🔥", "🔨", "💰", "😱", "💀", "🏏", "👏", "😂", "👀", "🏆"];

export function ChatPanel({
  snapshot,
  me,
  onSendChat,
  onDeleteMessage,
  onOpenTradeModal,
  onRespondTrade,
}: ChatPanelProps) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [showEmojis, setShowEmojis] = useState(false);
  const [showGifSearch, setShowGifSearch] = useState(false);
  const [gifQuery, setGifQuery] = useState("cricket celebration");
  const [gifs, setGifs] = useState<
    Array<{ id: string; title: string; url: string; previewUrl: string }>
  >([]);
  const [gifNote, setGifNote] = useState<string | null>(null);
  const [gifLoading, setGifLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tradeBusyId, setTradeBusyId] = useState<string | null>(null);
  const [tradeError, setTradeError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const bottomRef = useRef<HTMLDivElement>(null);

  const playersMap = useMemo(
    () => new Map<string, Player>(snapshot.players.map((p) => [p.id, p])),
    [snapshot.players]
  );

  const clockOffsetRef = useRef(0);
  useEffect(() => {
    const srv = new Date(snapshot.serverNow).getTime();
    if (!Number.isNaN(srv)) {
      clockOffsetRef.current = srv - Date.now();
      setNowMs(Date.now() + clockOffsetRef.current);
    }
  }, [snapshot.serverNow]);

  const openTrades = useMemo(
    () => (snapshot.trades ?? []).filter((t) => t.status === "open"),
    [snapshot.trades]
  );

  useEffect(() => {
    if (openTrades.length === 0) return;
    const id = setInterval(() => {
      setNowMs(Date.now() + clockOffsetRef.current);
    }, 1000);
    return () => clearInterval(id);
  }, [openTrades.length]);

  const canPostTrade =
    Boolean(onOpenTradeModal) &&
    me?.role === "player" &&
    Boolean(me.franchiseCode) &&
    (snapshot.room.status === "in_progress" ||
      snapshot.room.status === "paused") &&
    (snapshot.settings.tradeCardsPerTeam ?? 3) > 0;

  const myCardsLeft = me
    ? Math.max(
        0,
        (snapshot.settings.tradeCardsPerTeam ?? 3) - (me.tradeCardsUsed ?? 0)
      )
    : 0;

  const squadPriceMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of snapshot.squads) map.set(s.playerId, s.purchasePriceLakhs);
    return map;
  }, [snapshot.squads]);

  const formatCountdown = (expiresAt: string) => {
    const remainingSec = Math.max(
      0,
      Math.ceil((new Date(expiresAt).getTime() - nowMs) / 1000)
    );
    const m = Math.floor(remainingSec / 60);
    const s = remainingSec % 60;
    return {
      remainingSec,
      label: `${m}:${String(s).padStart(2, "0")}`,
    };
  };

  const handleTradeDecision = async (
    trade: TradeProposal,
    decision: "accept" | "decline" | "cancel"
  ) => {
    if (!onRespondTrade || tradeBusyId) return;
    setTradeBusyId(trade.id);
    setTradeError(null);
    try {
      await onRespondTrade({
        action: "respond",
        tradeId: trade.id,
        decision,
      });
    } catch (err) {
      setTradeError(
        err instanceof Error ? err.message : "Trade response failed."
      );
    } finally {
      setTradeBusyId(null);
    }
  };

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [snapshot.chatMessages.length]);

  const submitText = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    setError(null);
    try {
      await onSendChat({ messageType: "text", content: trimmed });
      setText("");
      setShowEmojis(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send");
    } finally {
      setSending(false);
    }
  };

  const sendReaction = async (emoji: string) => {
    setError(null);
    try {
      await onSendChat({ messageType: "reaction", content: emoji });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to react");
    }
  };

  const searchGifs = async (q: string) => {
    setGifLoading(true);
    setGifNote(null);
    try {
      const res = await fetch(`/api/gifs/search?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      setGifs(data.gifs ?? []);
      if (!data.configured && data.note) {
        setGifNote(data.note);
      }
    } catch {
      setGifNote("GIF search unavailable right now.");
    } finally {
      setGifLoading(false);
    }
  };

  const renderMessage = (msg: ChatMessage) => {
    if (msg.senderRole === "system") {
      return (
        <div
          key={msg.id}
          className="rounded-xl border border-amber-400/20 bg-amber-400/10 px-3 py-2 text-xs text-amber-100"
        >
          <span className="font-bold text-amber-300">AUCTIONEER: </span>
          {msg.content}
        </div>
      );
    }

    const franchise = msg.franchiseCode ? FRANCHISE_MAP[msg.franchiseCode] : null;
    const avatarBg = franchise?.primaryColor ?? "#334155";
    const avatarFg = franchise?.textColor ?? "#FFFFFF";

    return (
      <div
        key={msg.id}
        className="group flex items-start gap-2.5 rounded-xl bg-slate-950/50 p-2.5 border border-white/5"
      >
        <div
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-black shadow"
          style={{ backgroundColor: avatarBg, color: avatarFg }}
        >
          {getInitials(msg.senderName)}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className="text-xs font-bold"
              style={{ color: franchise?.primaryColor ?? "#93C5FD" }}
            >
              {msg.senderName}
            </span>
            {msg.franchiseCode ? (
              <Badge variant="default" className="px-1.5 py-0 text-[10px]">
                {msg.franchiseCode}
              </Badge>
            ) : (
              <Badge variant="sky" className="px-1.5 py-0 text-[10px]">
                SPECTATOR
              </Badge>
            )}
            <span className="text-[10px] text-slate-500">
              {new Date(msg.createdAt).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
          </div>

          {msg.messageType === "gif" && msg.gifUrl ? (
            <div className="mt-1.5 overflow-hidden rounded-lg border border-white/10 max-w-[220px]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={msg.gifUrl}
                alt={msg.content}
                className="w-full h-auto max-h-40 object-cover"
              />
            </div>
          ) : msg.messageType === "reaction" ? (
            <div className="mt-1 text-2xl leading-none">{msg.content}</div>
          ) : (
            <p className="mt-0.5 text-sm text-slate-100 break-words leading-snug">
              {msg.content}
            </p>
          )}
        </div>

        {me?.isHost && onDeleteMessage && (
          <button
            type="button"
            onClick={() => onDeleteMessage(msg.id)}
            className="opacity-0 group-hover:opacity-100 text-slate-500 hover:text-rose-400 transition cursor-pointer p-1"
            title="Delete message"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="flex h-full flex-col rounded-2xl border border-white/10 bg-slate-900/80 backdrop-blur-md overflow-hidden">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3 gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-white">Live Room Chat</h3>
          <p className="text-[11px] text-slate-400">
            {snapshot.members.filter((m) => !m.isKicked).length} active in room
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {canPostTrade && (
            <button
              type="button"
              onClick={onOpenTradeModal}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-400/50 bg-amber-400/15 px-2.5 py-1 text-[11px] font-bold text-amber-300 hover:bg-amber-400/25 transition cursor-pointer"
              title="Post & pin a 3-minute trade in chat"
            >
              <ArrowLeftRight className="h-3 w-3" />
              <span>Trade</span>
              <span className="inline-flex items-center gap-0.5 text-[10px] text-emerald-300">
                <Ticket className="h-2.5 w-2.5" />
                {myCardsLeft}
              </span>
            </button>
          )}
          <div className="flex items-center gap-0.5">
            {QUICK_EMOJIS.slice(0, 4).map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => sendReaction(em)}
                className="rounded-lg p-1 text-base hover:bg-white/10 transition cursor-pointer"
                title={`React ${em}`}
              >
                {em}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Pinned 3-Minute Active Trade Offers */}
      {openTrades.length > 0 && (
        <div className="border-b border-amber-400/30 bg-amber-400/10 p-2.5 space-y-2 max-h-60 overflow-y-auto">
          <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-amber-300">
            <span className="flex items-center gap-1">
              <Pin className="h-3 w-3" />
              Pinned Live Trades ({openTrades.length})
            </span>
            <span className="text-slate-300 font-semibold">3m window</span>
          </div>

          {tradeError && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/20 px-2 py-1 text-[11px] text-rose-200">
              {tradeError}
            </div>
          )}

          {openTrades.map((trade) => {
            const { remainingSec, label } = formatCountdown(trade.expiresAt);
            const isProposer = me?.id === trade.proposerMemberId;
            const isTargetOrOpen =
              me?.role === "player" &&
              Boolean(me.franchiseCode) &&
              !isProposer &&
              (!trade.targetFranchise ||
                trade.targetFranchise === me.franchiseCode);
            const tradingWindowOpen =
              snapshot.room.status === "in_progress" ||
              snapshot.room.status === "paused";

            return (
              <div
                key={trade.id}
                className="rounded-xl border border-amber-400/30 bg-slate-950/90 p-2.5 text-xs space-y-2 shadow"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <FranchiseBadge code={trade.proposerFranchise} size="xs" />
                    <span className="font-black text-white">
                      {trade.proposerFranchise}
                    </span>
                    <span className="text-slate-400">→</span>
                    <Badge
                      variant={trade.targetFranchise ? "sky" : "gold"}
                      className="px-1.5 py-0 text-[10px]"
                    >
                      {trade.targetFranchise ?? "ANY TEAM"}
                    </Badge>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[11px] font-black ${
                      remainingSec <= 30
                        ? "bg-rose-500/25 text-rose-300"
                        : "bg-amber-400/20 text-amber-300"
                    }`}
                  >
                    <Clock className="h-3 w-3" />
                    {label}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className="rounded-lg bg-slate-900/90 p-1.5 border border-white/10">
                    <div className="text-[9px] font-bold uppercase text-amber-300">
                      Gives
                    </div>
                    <div className="mt-0.5 space-y-0.5 text-slate-100 font-semibold">
                      {trade.offerPlayerIds.map((pid) => {
                        const p = playersMap.get(pid);
                        const price = squadPriceMap.get(pid);
                        return (
                          <div key={pid} className="truncate">
                            {p?.name ?? pid}
                            {price !== undefined && (
                              <span className="text-amber-300 font-normal">
                                {" "}
                                ({formatCurrencyLakhs(price)})
                              </span>
                            )}
                          </div>
                        );
                      })}
                      {trade.offerCashLakhs > 0 && (
                        <div className="text-emerald-400 font-black">
                          + {formatCurrencyLakhs(trade.offerCashLakhs)}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="rounded-lg bg-slate-900/90 p-1.5 border border-white/10">
                    <div className="text-[9px] font-bold uppercase text-emerald-300">
                      Wants
                    </div>
                    <div className="mt-0.5 space-y-0.5 text-slate-100 font-semibold">
                      {trade.requestPlayerIds.map((pid) => {
                        const p = playersMap.get(pid);
                        const price = squadPriceMap.get(pid);
                        return (
                          <div key={pid} className="truncate">
                            {p?.name ?? pid}
                            {price !== undefined && (
                              <span className="text-amber-300 font-normal">
                                {" "}
                                ({formatCurrencyLakhs(price)})
                              </span>
                            )}
                          </div>
                        );
                      })}
                      {trade.requestCashLakhs > 0 && (
                        <div className="text-amber-300 font-black">
                          + {formatCurrencyLakhs(trade.requestCashLakhs)}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {trade.note && (
                  <p className="text-[11px] italic text-slate-400">
                    &ldquo;{trade.note}&rdquo;
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  {isTargetOrOpen && tradingWindowOpen && onRespondTrade && (
                    <Button
                      type="button"
                      size="sm"
                      disabled={tradeBusyId === trade.id || myCardsLeft <= 0}
                      onClick={() => handleTradeDecision(trade, "accept")}
                      className="h-7 px-2.5 text-[11px] font-black bg-emerald-500 text-slate-950 hover:bg-emerald-400 flex-1"
                    >
                      {tradeBusyId === trade.id
                        ? "..."
                        : myCardsLeft <= 0
                        ? "0 Trade Cards Left"
                        : "Accept Trade (1 Card)"}
                    </Button>
                  )}
                  {isTargetOrOpen &&
                    trade.targetFranchise &&
                    onRespondTrade && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={tradeBusyId === trade.id}
                        onClick={() => handleTradeDecision(trade, "decline")}
                        className="h-7 px-2 text-[11px]"
                      >
                        Decline
                      </Button>
                    )}
                  {(isProposer || me?.isHost) && onRespondTrade && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={tradeBusyId === trade.id}
                      onClick={() => handleTradeDecision(trade, "cancel")}
                      className="h-7 px-2.5 text-[11px] text-rose-300 border-rose-500/30 hover:bg-rose-500/15"
                    >
                      Cancel &amp; Return
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2 min-h-[260px] max-h-[460px] lg:max-h-[540px]">
        {snapshot.chatMessages.map(renderMessage)}
        <div ref={bottomRef} />
      </div>

      {/* GIF Drawer */}
      {showGifSearch && (
        <div className="border-t border-white/10 bg-slate-950/90 p-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-white">Search GIFs</span>
            <button
              type="button"
              onClick={() => setShowGifSearch(false)}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex gap-2">
            <Input
              value={gifQuery}
              onChange={(e) => setGifQuery(e.target.value)}
              placeholder="Search cricket, shocked, gavel..."
              className="h-9 text-xs"
            />
            <Button
              type="button"
              size="sm"
              onClick={() => searchGifs(gifQuery)}
              disabled={gifLoading}
            >
              {gifLoading ? "..." : "Go"}
            </Button>
          </div>
          {gifNote && <p className="text-[11px] text-amber-300">{gifNote}</p>}
          {gifs.length > 0 && (
            <div className="grid grid-cols-3 gap-1.5 max-h-40 overflow-y-auto">
              {gifs.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={async () => {
                    await onSendChat({
                      messageType: "gif",
                      content: g.title,
                      gifUrl: g.url,
                    });
                    setShowGifSearch(false);
                  }}
                  className="overflow-hidden rounded-lg border border-white/10 hover:border-amber-400 cursor-pointer"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={g.previewUrl}
                    alt={g.title}
                    className="h-16 w-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Emoji Picker */}
      {showEmojis && (
        <div className="border-t border-white/10 bg-slate-950/90 px-3 py-2 flex flex-wrap gap-1.5">
          {QUICK_EMOJIS.map((em) => (
            <button
              key={em}
              type="button"
              onClick={() => setText((prev) => prev + em)}
              className="rounded-lg p-1.5 text-lg hover:bg-white/10 cursor-pointer"
            >
              {em}
            </button>
          ))}
        </div>
      )}

      {error && (
        <div className="px-3 py-1 text-[11px] text-rose-400 bg-rose-950/40">
          {error}
        </div>
      )}

      {/* Input Bar */}
      <form
        onSubmit={submitText}
        className="border-t border-white/10 bg-slate-950/70 p-2.5 flex items-center gap-1.5"
      >
        <button
          type="button"
          onClick={() => {
            setShowEmojis((v) => !v);
            setShowGifSearch(false);
          }}
          className="rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-amber-300 cursor-pointer"
          title="Emojis"
        >
          <Smile className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            const next = !showGifSearch;
            setShowGifSearch(next);
            setShowEmojis(false);
            if (next && gifs.length === 0) searchGifs(gifQuery);
          }}
          className="rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-sky-300 cursor-pointer"
          title="Send GIF"
        >
          <ImageIcon className="h-4 w-4" />
        </button>
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={400}
          placeholder={me ? "Say something..." : "Join room to chat"}
          disabled={!me}
          className="h-9 text-xs flex-1"
        />
        <Button
          type="submit"
          size="icon"
          disabled={!me || sending || !text.trim()}
          className="h-9 w-9 shrink-0"
        >
          <Send className="h-4 w-4" />
        </Button>
      </form>
    </div>
  );
}
