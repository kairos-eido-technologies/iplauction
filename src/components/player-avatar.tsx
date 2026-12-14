"use client";

import { useState } from "react";
import { Plane, Shield } from "lucide-react";
import type { Player } from "@/types/auction";
import { cn } from "@/lib/utils";
import { getRoleLabel } from "@/lib/format";

interface PlayerAvatarProps {
  player: Player;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const ROLE_PALETTE: Record<Player["role"], { bg: string; glow: string }> = {
  BAT: {
    bg: "from-sky-600/40 via-indigo-950/90 to-slate-950",
    glow: "rgba(56, 189, 248, 0.35)",
  },
  BOWL: {
    bg: "from-rose-600/40 via-slate-900/90 to-slate-950",
    glow: "rgba(244, 63, 94, 0.35)",
  },
  AR: {
    bg: "from-amber-500/40 via-slate-900/90 to-slate-950",
    glow: "rgba(245, 158, 11, 0.35)",
  },
  WK: {
    bg: "from-emerald-500/40 via-slate-900/90 to-slate-950",
    glow: "rgba(16, 185, 129, 0.35)",
  },
};

export function PlayerAvatar({
  player,
  size = "lg",
  className,
}: PlayerAvatarProps) {
  const [imgError, setImgError] = useState(false);
  const palette = ROLE_PALETTE[player.role];
  const hasPhoto = Boolean(player.photoUrl) && !imgError;

  const sizeClass =
    size === "sm"
      ? "h-12 w-12 rounded-xl"
      : size === "md"
      ? "h-24 w-24 rounded-2xl"
      : "h-44 w-36 sm:h-52 sm:w-44 rounded-2xl";

  return (
    <div
      className={cn(
        "relative shrink-0 overflow-hidden border border-white/15 bg-gradient-to-b shadow-2xl",
        palette.bg,
        sizeClass,
        className
      )}
      style={{
        boxShadow:
          size === "lg" ? `0 18px 40px -12px ${palette.glow}` : undefined,
      }}
    >
      {hasPhoto ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={player.photoUrl!}
          alt={player.name}
          onError={() => setImgError(true)}
          className="h-full w-full object-cover object-top"
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-end relative select-none">
          {/* Stylized Stadium Broadcast Player Silhouette + Jersey */}
          <svg
            viewBox="0 0 140 170"
            className="h-[92%] w-[92%] drop-shadow-lg"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id={`jersey-${player.id}`} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#1e293b" />
                <stop offset="100%" stopColor="#0f172a" />
              </linearGradient>
            </defs>
            {/* Floodlight halo */}
            <circle cx="70" cy="48" r="36" fill="white" fillOpacity="0.06" />
            {/* Head silhouette */}
            <circle cx="70" cy="46" r="22" fill="#cbd5e1" fillOpacity="0.88" />
            {/* Neck */}
            <rect x="61" y="65" width="18" height="14" rx="5" fill="#94a3b8" fillOpacity="0.85" />
            {/* Shoulders & Jersey */}
            <path
              d="M22 108C25 84 44 76 70 76C96 76 115 84 118 108L125 168H15L22 108Z"
              fill={`url(#jersey-${player.id})`}
              stroke="rgba(255,255,255,0.22)"
              strokeWidth="2"
            />
            {/* Jersey Collar Accent */}
            <path
              d="M52 77L70 94L88 77"
              fill="none"
              stroke="#fbbf24"
              strokeWidth="3.5"
              strokeLinecap="round"
            />
            {/* Jersey Number */}
            <text
              x="70"
              y="138"
              textAnchor="middle"
              fill="#fbbf24"
              fontSize="30"
              fontWeight="900"
              fontFamily="system-ui, sans-serif"
              opacity="0.92"
            >
              {player.jerseyNumber}
            </text>
          </svg>
        </div>
      )}

      {/* Corner Role & Overseas Indicators for Large Cards */}
      {size === "lg" && (
        <>
          <div className="absolute top-2 left-2 rounded-lg bg-slate-950/85 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-300 border border-amber-400/30 backdrop-blur-sm">
            {player.role} • {getRoleLabel(player.role)}
          </div>
          {player.isOverseas && (
            <div
              className="absolute top-2 right-2 flex h-6 w-6 items-center justify-center rounded-full bg-sky-500/90 text-slate-950 shadow"
              title={`Overseas (${player.country})`}
            >
              <Plane className="h-3.5 w-3.5" />
            </div>
          )}
          {!player.isVerifiedLiveData && (
            <div className="absolute bottom-1.5 inset-x-1.5 rounded-md bg-slate-950/80 px-1.5 py-0.5 text-center text-[9px] font-medium text-slate-300 border border-white/10">
              <Shield className="inline h-2.5 w-2.5 mr-1 text-amber-400" />
              {player.marqueeTier.toUpperCase()}
            </div>
          )}
        </>
      )}
    </div>
  );
}
