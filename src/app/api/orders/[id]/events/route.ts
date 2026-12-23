// GET /api/orders/<id>/events: live order status as Server-Sent Events.
// Sends the order now and again whenever its status changes, and ends when it's final.
// Serverless functions can't run forever, so the stream closes after 50 s and the
// browser's EventSource reconnects by itself.
import { getOrder } from "@/lib/commerce/orders";
import { withUser } from "@/lib/http";

export const maxDuration = 60;
const STREAM_MS = 50_000;
const CHECK_MS = 2_500;
const FINAL = ["DELIVERED", "CANCELLED"];

export const GET = withUser(async (user, req, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  let order = await getOrder(user, id); // someone else's order: a normal 404, before any streaming

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (text: string) => controller.enqueue(encoder.encode(text));
      const stopAt = Date.now() + STREAM_MS;
      try {
        send(`retry: 1000\ndata: ${JSON.stringify(order)}\n\n`);
        while (!FINAL.includes(order.status) && Date.now() < stopAt && !req.signal.aborted) {
          await new Promise((r) => setTimeout(r, CHECK_MS));
          const latest = await getOrder(user, id);
          send(latest.status === order.status ? ": still here\n\n" : `data: ${JSON.stringify(latest)}\n\n`);
          order = latest;
        }
        controller.close();
      } catch {
        try { controller.close(); } catch { /* the browser already left */ }
      }
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" },
  });
});
