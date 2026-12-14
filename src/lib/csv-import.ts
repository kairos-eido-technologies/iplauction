import type { Player, PlayerRole } from "@/types/auction";

/**
 * Parses an admin/host-uploaded CSV (e.g., exported from Cricsheet summaries or custom sheets)
 * into normalized Player objects, explicitly marking incomplete stats instead of inventing them.
 *
 * Expected headers (case-insensitive, flexible):
 * name, country, role, batting_style, bowling_style, base_price_lakhs, matches, runs, batting_avg, strike_rate, wickets, economy, photo_url
 */
export function parsePlayersCsv(csvText: string, poolTag = "ipl-2025-mega"): Player[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) {
    throw new Error("CSV must include a header row and at least one player row.");
  }

  const splitCsvRow = (row: string): string[] => {
    const out: string[] = [];
    let current = "";
    let inQuotes = false;
    for (let i = 0; i < row.length; i++) {
      const ch = row[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === "," && !inQuotes) {
        out.push(current.trim());
        current = "";
      } else {
        current += ch;
      }
    }
    out.push(current.trim());
    return out;
  };

  const headers = splitCsvRow(lines[0]).map((h) => h.toLowerCase().replace(/\s+/g, "_"));
  const idx = (name: string) => headers.indexOf(name);

  const nameIdx = idx("name");
  if (nameIdx === -1) {
    throw new Error("CSV header must contain a 'name' column.");
  }

  const numOrNull = (val: string | undefined): number | null => {
    if (!val || val === "-" || val.toLowerCase() === "na" || val.toLowerCase() === "n/a") {
      return null;
    }
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
  };

  const normalizeRole = (raw: string | undefined): PlayerRole => {
    const r = (raw ?? "BAT").toUpperCase();
    if (r.includes("WK") || r.includes("KEEP")) return "WK";
    if (r.includes("AR") || r.includes("ALL")) return "AR";
    if (r.includes("BOWL")) return "BOWL";
    return "BAT";
  };

  const players: Player[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvRow(lines[i]);
    const name = cols[nameIdx]?.trim();
    if (!name) continue;

    const country = cols[idx("country")] || "India";
    const isOverseas = country.toLowerCase() !== "india";
    const role = normalizeRole(cols[idx("role")]);
    const basePriceLakhs = numOrNull(cols[idx("base_price_lakhs")]) ?? 50;
    const matches = numOrNull(cols[idx("matches")]);
    const runs = numOrNull(cols[idx("runs")]);
    const battingAvg = numOrNull(cols[idx("batting_avg")]);
    const strikeRate = numOrNull(cols[idx("strike_rate")]);
    const wickets = numOrNull(cols[idx("wickets")]);
    const economy = numOrNull(cols[idx("economy")]);
    const photoUrl = cols[idx("photo_url")] || null;

    const hasFullCoreStats = matches !== null && (runs !== null || wickets !== null);

    players.push({
      id: `csv-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${i}`,
      name,
      country,
      isOverseas,
      role,
      battingStyle: cols[idx("batting_style")] || "Unknown",
      bowlingStyle: cols[idx("bowling_style")] || "Unknown",
      basePriceLakhs: Math.max(20, Math.round(basePriceLakhs)),
      marqueeTier: basePriceLakhs >= 200 ? "marquee" : basePriceLakhs >= 100 ? "capped" : "uncapped",
      poolTags: [poolTag, "custom"],
      previousTeams: [],
      photoUrl,
      jerseyNumber: (i % 99) + 1,
      availabilityStatus: "available",
      dataSourceLabel: "Host CSV Import",
      isVerifiedLiveData: false,
      dataCompleteness: hasFullCoreStats ? "verified" : "incomplete",
      specialties: ["CSV Imported"],
      stats: {
        matches,
        innings: null,
        runs,
        battingAvg,
        strikeRate,
        highestScore: null,
        fifties: null,
        hundreds: null,
        wickets,
        bowlingAvg: null,
        economy,
        bestBowling: null,
        recentFormSummary: null,
        recentFormRating: null,
        seasonStats: [],
        statsNote: hasFullCoreStats
          ? "Imported via host CSV. Missing fields intentionally left blank."
          : "Incomplete CSV statistics — missing fields are not estimated.",
      },
    });
  }

  if (players.length === 0) {
    throw new Error("No valid player rows were found in the CSV.");
  }

  return players;
}
