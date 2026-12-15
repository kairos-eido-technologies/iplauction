import { NextResponse } from "next/server";
import { z } from "zod";
import { createRoom } from "@/lib/server/auction-engine";
import { FRANCHISES } from "@/lib/constants";
import type { FranchiseCode } from "@/types/auction";

const validCodes = FRANCHISES.map((f) => f.code) as [FranchiseCode, ...FranchiseCode[]];

const createRoomSchema = z.object({
  roomName: z.string().trim().min(2).max(48),
  hostDisplayName: z.string().trim().min(2).max(28),
  hostFranchiseCode: z.enum(validCodes).nullable().optional(),
  participantToken: z.string().optional(),
  themeId: z
    .enum([
      "ipl-broadcast",
      "dark-stadium",
      "neon-cricket",
      "royal-gold",
      "classic-cricket",
    ])
    .optional(),
  settings: z.object({
    seasonPool: z.string().default("ipl-2025-mega"),
    startingPurseLakhs: z.number().int().min(1000).max(50000).default(12000),
    minSquadSize: z.number().int().min(11).max(25).default(15),
    maxSquadSize: z.number().int().min(11).max(30).default(25),
    maxOverseas: z.number().int().min(1).max(12).default(8),
    basePriceMode: z
      .enum(["standard", "uniform_50l", "uniform_200l"])
      .default("standard"),
    bidIncrementMode: z
      .enum(["ipl_tiered", "fixed_25l", "fixed_50l", "fixed_100l"])
      .default("ipl_tiered"),
    timerDurationSec: z.number().int().min(5).max(120).default(15),
    auctionFormat: z
      .enum(["standard", "marquee_first", "accelerated"])
      .default("standard"),
    enabledFranchises: z.array(z.enum(validCodes)).min(2).max(10),
    roastLevel: z.enum(["friendly", "savage", "no_mercy"]).default("savage"),
    tradeCardsPerTeam: z.number().int().min(0).max(10).default(3),
  }),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = createRoomSchema.parse(body);

    if (parsed.settings.maxSquadSize < parsed.settings.minSquadSize) {
      return NextResponse.json(
        { error: "Maximum squad size must be >= minimum squad size." },
        { status: 400 }
      );
    }

    const result = await createRoom(parsed);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    const message =
      err instanceof z.ZodError
        ? err.issues[0]?.message ?? "Invalid room configuration."
        : err instanceof Error
        ? err.message
        : "Failed to create room.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
