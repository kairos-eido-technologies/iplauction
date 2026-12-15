import { NextResponse } from "next/server";
import { z } from "zod";
import { executeHostAction } from "@/lib/server/auction-engine";

const hostActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start_auction") }),
  z.object({ action: z.literal("pause_auction") }),
  z.object({ action: z.literal("resume_auction") }),
  z.object({ action: z.literal("end_auction") }),
  z.object({ action: z.literal("next_player") }),
  z.object({ action: z.literal("skip_player") }),
  z.object({
    action: z.literal("jump_to_set"),
    setNo: z.number().int().min(0).max(50),
  }),
  z.object({
    action: z.literal("re_auction_unsold"),
    playerId: z.string().optional(),
  }),
  z.object({
    action: z.literal("correct_mistake"),
    mode: z.enum(["undo_last_bid", "revert_last_sale"]),
  }),
  z.object({
    action: z.literal("set_timer"),
    timerDurationSec: z.number().int().min(5).max(120),
    lotPlayerId: z.string().optional(),
  }),
  z.object({
    action: z.literal("set_increment"),
    bidIncrementMode: z.enum([
      "ipl_tiered",
      "fixed_25l",
      "fixed_50l",
      "fixed_100l",
    ]),
  }),
  z.object({
    action: z.literal("set_theme"),
    themeId: z.enum([
      "ipl-broadcast",
      "dark-stadium",
      "neon-cricket",
      "royal-gold",
      "classic-cricket",
    ]),
  }),
  z.object({
    action: z.literal("set_roast_level"),
    roastLevel: z.enum(["friendly", "savage", "no_mercy"]),
  }),
  z.object({
    action: z.literal("set_trade_cards"),
    tradeCardsPerTeam: z.number().int().min(0).max(10),
  }),
  z.object({
    action: z.literal("toggle_entry_lock"),
    locked: z.boolean(),
  }),
  z.object({ action: z.literal("close_room") }),
  z.object({
    action: z.literal("kick_member"),
    memberId: z.string().min(1),
  }),
  z.object({
    action: z.literal("delete_chat"),
    messageId: z.string().min(1),
  }),
  z.object({
    action: z.literal("import_csv"),
    csvText: z.string().min(10).max(200_000),
  }),
]);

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
    const parsed = hostActionSchema.parse(body);

    const snapshot = await executeHostAction(code, token, parsed);
    return NextResponse.json({ snapshot });
  } catch (err) {
    const message =
      err instanceof z.ZodError
        ? err.issues[0]?.message ?? "Invalid host command"
        : err instanceof Error
        ? err.message
        : "Host command failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
