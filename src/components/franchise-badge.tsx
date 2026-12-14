"use client";

import { FRANCHISE_MAP } from "@/lib/constants";
import type { FranchiseCode } from "@/types/auction";
import { cn } from "@/lib/utils";

interface FranchiseBadgeProps {
  code: FranchiseCode;
  size?: "xs" | "sm" | "md" | "lg";
  showName?: boolean;
  className?: string;
}

function FranchiseEmblem({ code }: { code: FranchiseCode }) {
  switch (code) {
    case "CSK":
      // Roaring Lion Crown Crest
      return (
        <svg viewBox="0 0 40 40" className="h-[72%] w-[72%]" aria-hidden="true">
          <path
            d="M11 16L14 9L20 13L26 9L29 16L27 25C25 29 22.5 31 20 32C17.5 31 15 29 13 25L11 16Z"
            fill="currentColor"
            fillOpacity="0.92"
          />
          <circle cx="17" cy="20" r="1.5" fill="#0081E9" />
          <circle cx="23" cy="20" r="1.5" fill="#0081E9" />
          <path d="M16.5 25.5H23.5" stroke="#0081E9" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case "MI":
      // Chakra Hurricane Crest
      return (
        <svg viewBox="0 0 40 40" className="h-[76%] w-[76%]" aria-hidden="true">
          <circle cx="20" cy="20" r="11" fill="none" stroke="currentColor" strokeWidth="2.4" />
          <circle cx="20" cy="20" r="3.5" fill="#D1AB3E" />
          <path
            d="M20 7V15M20 25V33M7 20H15M25 20H33M11 11L16.5 16.5M23.5 23.5L29 29M29 11L23.5 16.5M16.5 23.5L11 29"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      );
    case "RCB":
      // Royal Crown & Rampant Emblem
      return (
        <svg viewBox="0 0 40 40" className="h-[74%] w-[74%]" aria-hidden="true">
          <path
            d="M10 15L14 8L20 13L26 8L30 15H10Z"
            fill="#F5B700"
          />
          <path
            d="M13 17H27L25 29L20 33L15 29L13 17Z"
            fill="currentColor"
            fillOpacity="0.92"
          />
          <path d="M20 19V29M16 23H24" stroke="#EC1C24" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );
    case "KKR":
      // Knight Helmet Crest
      return (
        <svg viewBox="0 0 40 40" className="h-[74%] w-[74%]" aria-hidden="true">
          <path
            d="M20 6C27 6 31 11 31 19V27L20 34L9 27V19C9 11 13 6 20 6Z"
            fill="currentColor"
            fillOpacity="0.25"
            stroke="#F5D042"
            strokeWidth="2"
          />
          <path
            d="M14 14L20 9L26 14V21L20 26L14 21V14Z"
            fill="#F5D042"
          />
          <path d="M16 18H24" stroke="#3A225D" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );
    case "SRH":
      // Rising Phoenix Sunburst
      return (
        <svg viewBox="0 0 40 40" className="h-[76%] w-[76%]" aria-hidden="true">
          <circle cx="20" cy="23" r="6" fill="currentColor" />
          <path
            d="M8 25C11 17 15 14 20 8C25 14 29 17 32 25C28 22 24 21 20 21C16 21 12 22 8 25Z"
            fill="currentColor"
            fillOpacity="0.88"
          />
          <path d="M10 29H30" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );
    case "RR":
      // Royal Crown & Crest
      return (
        <svg viewBox="0 0 40 40" className="h-[74%] w-[74%]" aria-hidden="true">
          <path
            d="M8 26L11 13L17 19L20 10L23 19L29 13L32 26H8Z"
            fill="currentColor"
          />
          <rect x="9" y="28" width="22" height="3.5" rx="1.75" fill="#FDE047" />
        </svg>
      );
    case "DC":
      // Roaring Tiger Dual Shield
      return (
        <svg viewBox="0 0 40 40" className="h-[74%] w-[74%]" aria-hidden="true">
          <path
            d="M20 6L32 12V22C32 29 26 33 20 35C14 33 8 29 8 22V12L20 6Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.3"
          />
          <path
            d="M14 16L18 20L14 24M26 16L22 20L26 24M17 27H23"
            stroke="#FDE047"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "PBKS":
      // Shield & Lion Crest
      return (
        <svg viewBox="0 0 40 40" className="h-[74%] w-[74%]" aria-hidden="true">
          <path
            d="M20 7L31 11V21C31 27.5 26 32 20 34C14 32 9 27.5 9 21V11L20 7Z"
            fill="currentColor"
            fillOpacity="0.9"
          />
          <path
            d="M15 16L20 12L25 16L23 25H17L15 16Z"
            fill="#ED1B24"
          />
        </svg>
      );
    case "GT":
      // Lightning Kite Crest
      return (
        <svg viewBox="0 0 40 40" className="h-[76%] w-[76%]" aria-hidden="true">
          <path
            d="M22 6L11 22H19L17 34L29 18H21L22 6Z"
            fill="#B4975A"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "LSG":
      // Winged Bat & Trident Crest
      return (
        <svg viewBox="0 0 40 40" className="h-[76%] w-[76%]" aria-hidden="true">
          <path
            d="M7 15C12 15 15 18 20 22C25 18 28 15 33 15C30 22 26 26 20 29C14 26 10 22 7 15Z"
            fill="currentColor"
            fillOpacity="0.92"
          />
          <path
            d="M20 8V29M16 12L20 8L24 12"
            stroke="#F97316"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
}

export function FranchiseBadge({
  code,
  size = "md",
  showName = false,
  className,
}: FranchiseBadgeProps) {
  const f = FRANCHISE_MAP[code];
  const dims =
    size === "xs"
      ? "h-6 w-6 text-[8px]"
      : size === "sm"
      ? "h-8 w-8 text-[9px]"
      : size === "lg"
      ? "h-14 w-14 text-xs"
      : "h-10 w-10 text-[10px]";

  return (
    <div className={cn("inline-flex items-center gap-2.5", className)}>
      <div
        className={cn(
          "relative flex shrink-0 flex-col items-center justify-center rounded-xl font-black tracking-tighter shadow-md ring-1 ring-white/30 overflow-hidden",
          dims
        )}
        style={{
          background: `linear-gradient(135deg, ${f.primaryColor} 0%, ${f.secondaryColor} 100%)`,
          color: f.textColor,
        }}
        title={f.name}
      >
        <div className="flex h-full w-full items-center justify-center">
          <FranchiseEmblem code={code} />
        </div>
        <span className="absolute bottom-[1px] inset-x-0 text-center text-[7px] font-black leading-none tracking-tight bg-black/45 text-white py-[1px]">
          {f.code}
        </span>
      </div>
      {showName && (
        <div className="min-w-0">
          <div className="truncate font-bold text-white leading-tight">
            {f.name}
          </div>
          <div className="truncate text-[11px] text-slate-400">{f.city}</div>
        </div>
      )}
    </div>
  );
}
