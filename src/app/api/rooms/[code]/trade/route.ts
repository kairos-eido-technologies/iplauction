import { NextResponse } from "next/server";
import { z } from "zod";
import { FRANCHISES } from "@/lib/constants";
import { proposeTrade, respondToTrade } from "@/lib/server/auction-engine";
import type { FranchiseCode } from "@/types/auction";

const validCodes = FRANCHISES.map((f) => f.code) as [
  FranchiseCode,
  ...FranchiseCode[],
];

const tradeRequestSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("propose"),
    targetFranchise: z.enum(validCodes).nullable().optional(),
    offerPlayerIds: z.array(z.string().min(1)).max(10).default([]),
    offerCashLakhs: z.number().int().min(0).max(50000).default(0),
    requestPlayerIds: z.array(z.string().min(1)).max(10).default([]),
    requestCashLakhs: z.number().int().min(0).max(50000).default(0),
    note: z.string().max(120).nullable().optional(),
  }),
  z.object({
    action: z.literal("respond"),
    tradeId: z.string().min(1),
    decision: z.enum(["accept", "decline", "cancel"]),
  }),
]);

export async function POST(
  req: Request,
  { params }: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await params;
    const token = req.headers.get("x-participant-token");
    if (!token) {
      return NextResponse.json(
        { error: "Participant identity missing." },
        { status: 401 }
      );
    }

    const body = await req.json();
    const parsed = tradeRequestSchema.parse(body);

    if (parsed.action === "propose") {
      const result = await proposeTrade({
        code,
        participantToken: token,
        targetFranchise: parsed.targetFranchise ?? null,
        offerPlayerIds: parsed.offerPlayerIds,
        offerCashLakhs: parsed.offerCashLakhs,
        requestPlayerIds: parsed.requestPlayerIds,
        requestCashLakhs: parsed.requestCashLakhs,
        note: parsed.note ?? null,
      });
      return NextResponse.json(result);
    }

    const snapshot = await respondToTrade({
      code,
      participantToken: token,
      tradeId: parsed.tradeId,
      decision: parsed.decision,
    });
    return NextResponse.json({ snapshot });
  } catch (err) {
    const message =
      err instanceof z.ZodError
        ? err.issues[0]?.message ?? "Invalid trade request."
        : err instanceof Error
        ? err.message
        : "Trade action failed.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
