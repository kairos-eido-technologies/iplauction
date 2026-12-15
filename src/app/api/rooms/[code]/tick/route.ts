import { NextResponse } from "next/server";
import { getRoomSnapshotConditional } from "@/lib/server/auction-engine";
import { snapshotToDelta } from "@/lib/server/store";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await params;
    const token = req.headers.get("x-participant-token");
    const body = (await req.json().catch(() => ({}))) as {
      expectedVersion?: number;
      expectedUpdatedAt?: string;
    };

    const data = await getRoomSnapshotConditional({
      code,
      participantToken: token,
      sinceVersion: body.expectedVersion,
      sinceUpdatedAt: body.expectedUpdatedAt,
    });

    if (data.unchanged) {
      return NextResponse.json(data);
    }

    return NextResponse.json({
      delta: snapshotToDelta(data.snapshot, "lot"),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Tick sync failed" },
      { status: 400 }
    );
  }
}
