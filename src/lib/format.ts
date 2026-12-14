import type { BidIncrementMode } from "@/types/auction";

/**
 * Formats an integer amount in Lakhs into IPL broadcast currency string.
 * Examples:
 *  - 50 -> "₹50 L"
 *  - 200 -> "₹2 Cr"
 *  - 1250 -> "₹12.50 Cr"
 */
export function formatCurrencyLakhs(lakhs: number | null | undefined): string {
  if (lakhs === null || lakhs === undefined || Number.isNaN(lakhs)) {
    return "₹0";
  }
  if (lakhs < 100) {
    return `₹${lakhs} L`;
  }
  const crores = lakhs / 100;
  const formatted = Number.isInteger(crores)
    ? crores.toFixed(0)
    : crores.toFixed(2).replace(/0$/, "");
  return `₹${formatted} Cr`;
}

export function getNextBidIncrementLakhs(
  currentBidLakhs: number,
  mode: BidIncrementMode
): number {
  if (mode === "fixed_25l") return 25;
  if (mode === "fixed_50l") return 50;
  if (mode === "fixed_100l") return 100;
  // Standard IPL tiered increments
  if (currentBidLakhs < 100) return 5;
  if (currentBidLakhs < 200) return 10;
  if (currentBidLakhs < 500) return 20;
  return 25;
}

export function computeNextValidBidLakhs(
  currentBidLakhs: number,
  basePriceLakhs: number,
  hasHighestBidder: boolean,
  mode: BidIncrementMode
): number {
  if (!hasHighestBidder) {
    return basePriceLakhs;
  }
  return currentBidLakhs + getNextBidIncrementLakhs(currentBidLakhs, mode);
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function getRoleLabel(role: "BAT" | "BOWL" | "AR" | "WK"): string {
  switch (role) {
    case "BAT":
      return "Batter";
    case "BOWL":
      return "Bowler";
    case "AR":
      return "All-Rounder";
    case "WK":
      return "Wicketkeeper";
  }
}
