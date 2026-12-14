import { NextResponse } from "next/server";
import { z } from "zod";
import { generateRoomEvaluations } from "@/lib/server/auction-engine";

const evaluateSchema = z.object({
  roastLevel: z.enum(["friendly", "savage", "no_mercy"]).optional(),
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
    const parsed = evaluateSchema.parse(body);

    const snapshot = await generateRoomEvaluations({
      code,
      participantToken: token,
      roastLevel: parsed.roastLevel,
    });
    return NextResponse.json({ snapshot });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to run evaluation" },
      { status: 400 }
    );
  }
}
