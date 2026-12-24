import { trackOrder } from "@/domain/orders";
import { getRequestAuth } from "@/server/auth";
import { createAdminSupabase } from "@/server/supabase";

export const dynamic = "force-dynamic";

/**
 * Server-Sent Events (SSE) endpoint for live order status updates.
 * Closes cleanly after ~25s so it fits Vercel serverless function limits;
 * EventSource on the client automatically reconnects with the current status.
 */
export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await getRequestAuth(req);
  if (!auth) {
    return new Response(JSON.stringify({ error: "UNAUTHORIZED" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const { id } = await context.params;
  const admin = createAdminSupabase();
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const startedAt = Date.now();
      const maxWindowMs = 25_000;
      let lastSignature = "";

      const sendEvent = (event: string, data: unknown) => {
        if (closed) return;
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };

      const onAbort = () => {
        closed = true;
        try {
          controller.close();
        } catch {
          // Stream already closed.
        }
      };

      req.signal.addEventListener("abort", onAbort, { once: true });

      try {
        while (!closed && Date.now() - startedAt < maxWindowMs) {
          const order = await trackOrder(admin, auth.userId, id);
          const signature = `${order.status}:${order.events.length}`;

          if (signature !== lastSignature) {
            lastSignature = signature;
            sendEvent("order", order);
          }

          if (order.status === "DELIVERED" || order.status === "CANCELLED") {
            sendEvent("done", { status: order.status });
            break;
          }

          await new Promise((resolve) => setTimeout(resolve, 3000));
        }

        if (!closed) {
          sendEvent("reconnect", { retry_ms: 1500 });
        }
      } catch (err) {
        sendEvent("error", { message: err instanceof Error ? err.message : "Tracking error" });
      } finally {
        req.signal.removeEventListener("abort", onAbort);
        if (!closed) {
          closed = true;
          try {
            controller.close();
          } catch {
            // Already closed.
          }
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
