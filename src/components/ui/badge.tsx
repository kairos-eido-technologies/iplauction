import * as React from "react";
import { cn } from "@/lib/utils";

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: "default" | "gold" | "emerald" | "rose" | "sky" | "muted";
}

export function Badge({
  className,
  variant = "default",
  ...props
}: BadgeProps) {
  const styles: Record<NonNullable<BadgeProps["variant"]>, string> = {
    default: "bg-white/10 text-white border-white/15",
    gold: "bg-amber-400/15 text-amber-300 border-amber-400/35",
    emerald: "bg-emerald-400/15 text-emerald-300 border-emerald-400/35",
    rose: "bg-rose-500/15 text-rose-300 border-rose-500/35",
    sky: "bg-sky-400/15 text-sky-300 border-sky-400/35",
    muted: "bg-slate-800/80 text-slate-300 border-slate-700",
  };

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-wide",
        styles[variant],
        className
      )}
      {...props}
    />
  );
}
