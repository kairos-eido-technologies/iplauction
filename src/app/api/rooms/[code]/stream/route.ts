import { getRoomSnapshot } from "@/lib/server/auction-engine";
import { subscribeRoomUpdates } from "@/lib/server/store";

const MAX_STREAM_MS = 50_000;

export async function GET(
  req: Request,
  { params }: { params: Promise<{ code: string }> }
) {
  const { code } = await params;
  const encoder = new TextEncoder();
  const isServerless = Boolean(process.env.VERCEL);

  let unsubscribe: (() => void) | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  let maxTimer: ReturnType<typeof setTimeout> | null = null;

  const cleanup = () => {
    if (unsubscribe) {
      unsubscribe();
      unsubscribe = null;
    }
    if (heartbeat) {
      clearInterval(heartbeat);
      heartbeat = null;
    }
    if (maxTimer) {
      clearTimeout(maxTimer);
      maxTimer = null;
    }
  };

  const stream = new ReadableStream({
    async start(controller) {
      const sendEvent = (eventName: string, data: unknown) => {
        try {
          controller.enqueue(
            encoder.encode(
              `retry: 2500\nevent: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`
            )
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

      // On Vercel serverless, close immediately after sending snapshot so functions never hit 300s timeout
      if (isServerless) {
        controller.close();
        return;
      }

      unsubscribe = subscribeRoomUpdates(code, (snapshot) => {
        sendEvent("snapshot", snapshot);
      });

      heartbeat = setInterval(() => {
        sendEvent("ping", { serverNow: new Date().toISOString() });
      }, 15_000);

      maxTimer = setTimeout(() => {
        cleanup();
        try {
          controller.close();
        } catch {
          // ignore
        }
      }, MAX_STREAM_MS);

      req.signal.addEventListener("abort", () => {
        cleanup();
        try {
          controller.close();
        } catch {
          // ignore
        }
      });
    },
    cancel() {
      cleanup();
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
