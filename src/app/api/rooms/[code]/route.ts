import { NextResponse } from "next/server";
import { getRoomSnapshotConditional } from "@/lib/server/auction-engine";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await params;
    const token = req.headers.get("x-participant-token");
    const url = new URL(req.url);
    const sinceVerRaw = url.searchParams.get("sinceVersion");
    const sinceUpdatedAt = url.searchParams.get("sinceUpdatedAt");
    const sinceVersion =
      sinceVerRaw !== null && sinceVerRaw !== "" && !Number.isNaN(Number(sinceVerRaw))
        ? Number(sinceVerRaw)
        : undefined;

    const data = await getRoomSnapshotConditional({
      code,
      participantToken: token,
      sinceVersion,
      sinceUpdatedAt,
    });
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
