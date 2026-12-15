import { NextResponse } from "next/server";
import { z } from "zod";
import { sendChatMessage } from "@/lib/server/auction-engine";
import { snapshotToDelta } from "@/lib/server/store";

const chatSchema = z.object({
  messageType: z.enum(["text", "gif", "reaction"]).default("text"),
  content: z.string().max(400),
  gifUrl: z.string().url().nullable().optional(),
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
    const parsed = chatSchema.parse(body);
    const snapshot = await sendChatMessage({
      code,
      participantToken: token,
      messageType: parsed.messageType,
      content: parsed.content,
      gifUrl: parsed.gifUrl ?? null,
    });
    return NextResponse.json({ delta: snapshotToDelta(snapshot, "chat") });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to send message" },
      { status: 400 }
    );
  }
}
