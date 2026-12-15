import { NextResponse } from "next/server";
import { z } from "zod";
import { placeBid } from "@/lib/server/auction-engine";
import { snapshotToDelta } from "@/lib/server/store";

const bidSchema = z.object({
  expectedLotIndex: z.number().int().optional(),
});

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

    const body = await req.json().catch(() => ({}));
    const parsed = bidSchema.parse(body);

    const result = await placeBid({
      code,
      participantToken: token,
      expectedLotIndex: parsed.expectedLotIndex,
    });

    return NextResponse.json({
      delta: snapshotToDelta(result.snapshot, "bid"),
      amountLakhs: result.amountLakhs,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Bid rejected" },
      { status: 400 }
    );
  }
}
