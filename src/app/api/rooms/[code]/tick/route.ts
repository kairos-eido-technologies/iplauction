import { NextResponse } from "next/server";
import { getRoomSnapshot } from "@/lib/server/auction-engine";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await params;
    const token = req.headers.get("x-participant-token");
    const data = await getRoomSnapshot(code, token);
    return NextResponse.json(data);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Tick sync failed" },
      { status: 400 }
    );
  }
}
