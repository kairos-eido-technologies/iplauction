import { NextResponse } from "next/server";
import { z } from "zod";
import { submitPlayingXI } from "@/lib/server/auction-engine";

const xiSchema = z.object({
  playerIds: z.array(z.string().min(1)).length(11),
  captainId: z.string().min(1),
  viceCaptainId: z.string().min(1),
  impactPlayerId: z.string().min(1),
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
    const body = await req.json();
    const parsed = xiSchema.parse(body);

    const snapshot = await submitPlayingXI({
      code,
      participantToken: token,
      ...parsed,
    });

    return NextResponse.json({ snapshot });
  } catch (err) {
    const message =
      err instanceof z.ZodError
        ? err.issues[0]?.message ?? "Invalid Playing XI submission"
        : err instanceof Error
        ? err.message
        : "Failed to submit Playing XI";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
