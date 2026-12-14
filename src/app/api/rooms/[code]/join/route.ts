import { NextResponse } from "next/server";
import { z } from "zod";
import { joinOrUpdateMember } from "@/lib/server/auction-engine";
import { FRANCHISES } from "@/lib/constants";
import type { FranchiseCode } from "@/types/auction";

const validCodes = FRANCHISES.map((f) => f.code) as [FranchiseCode, ...FranchiseCode[]];

const joinSchema = z.object({
  displayName: z.string().trim().min(2).max(28),
  role: z.enum(["player", "spectator"]),
  franchiseCode: z.enum(validCodes).nullable().optional(),
  participantToken: z.string().nullable().optional(),
});

export async function POST(
  req: Request,
  { params }: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = await params;
    const body = await req.json();
    const parsed = joinSchema.parse(body);
    const headerToken = req.headers.get("x-participant-token");

    const result = await joinOrUpdateMember({
      code,
      participantToken: parsed.participantToken ?? headerToken,
      displayName: parsed.displayName,
      role: parsed.role,
      franchiseCode: parsed.franchiseCode ?? null,
    });

    return NextResponse.json(result);
  } catch (err) {
    const message =
      err instanceof z.ZodError
        ? err.issues[0]?.message ?? "Invalid join request"
        : err instanceof Error
        ? err.message
        : "Failed to join room";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
