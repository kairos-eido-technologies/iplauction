import { getRoomSnapshot } from "@/lib/server/auction-engine";
import { subscribeRoomUpdates } from "@/lib/server/store";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ code: string }> }
) {
  const { code } = await params;
  const encoder = new TextEncoder();

  let unsubscribe: (() => void) | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream({
    async start(controller) {
      const sendEvent = (eventName: string, data: unknown) => {
        try {
          controller.enqueue(
            encoder.encode(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`)
          );
        } catch {
          // Stream already closed
        }
      };

      try {
        const initial = await getRoomSnapshot(code, null);
        sendEvent("snapshot", initial.snapshot);
      } catch {
        sendEvent("error", { error: "Room not found" });
        controller.close();
        return;
      }

      unsubscribe = subscribeRoomUpdates(code, (snapshot) => {
        sendEvent("snapshot", snapshot);
      });

      heartbeat = setInterval(() => {
        sendEvent("ping", { serverNow: new Date().toISOString() });
      }, 15_000);

      req.signal.addEventListener("abort", () => {
        if (unsubscribe) unsubscribe();
        if (heartbeat) clearInterval(heartbeat);
        try {
          controller.close();
        } catch {
          // ignore
        }
      });
    },
    cancel() {
      if (unsubscribe) unsubscribe();
      if (heartbeat) clearInterval(heartbeat);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
