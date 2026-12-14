import { NextResponse } from "next/server";
import { passCurrentLot } from "@/lib/server/auction-engine";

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
    const snapshot = await passCurrentLot({ code, participantToken: token });
    return NextResponse.json({ snapshot });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unable to pass" },
      { status: 400 }
    );
  }
}
