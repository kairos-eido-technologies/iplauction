import { NextResponse } from "next/server";
import { getRoomSnapshot } from "@/lib/server/auction-engine";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await params;
    const token = req.headers.get("x-participant-token");
    const data = await getRoomSnapshot(code, token);
    return NextResponse.json(data);
  } catch (err) {
    if (err instanceof Error && err.message === "ROOM_NOT_FOUND") {
      return NextResponse.json({ error: "Room not found" }, { status: 404 });
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load room" },
      { status: 500 }
    );
  }
}
