// Order-status simulator: PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED.
//
// No background timers. Each stage happens at a fixed fraction of the simulated
// delivery time after placed_at, and whenever an order is read we "catch it up" to
// where it should be by now. Why: Vercel runs serverless functions that stop
// between requests, so a setInterval loop would silently die. Deriving status from
// time works on any host and survives restarts. Transitions are saved to
// order_events with their scheduled time, so the timeline is accurate.
import type { Queryable } from "../db";

export const STATUSES = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
export type OrderStatus = (typeof STATUSES)[number] | "CANCELLED";

// When each stage starts, as a fraction of the total simulated delivery time.
const STAGE_AT: Record<(typeof STATUSES)[number], number> = {
  PLACED: 0,
  ACCEPTED: 0.1,
  PREPARING: 0.25,
  OUT_FOR_DELIVERY: 0.6,
  DELIVERED: 1,
};

/** Real ETAs are 15–60 min; for demos the simulator compresses the whole journey (default 4 min). */
export function simulatedSeconds(): number {
  const s = Number(process.env.SIMULATOR_SECONDS);
  return Number.isFinite(s) && s > 0 ? s : 240;
}

/** Sent with every order. Without it, an assistant sees "20 min" delivered in 4 and suspects a lost parcel. */
export const simulationNote = () =>
  `Demo order: no real food or money. A simulator speeds up the journey, so it reaches DELIVERED about ${Math.max(1, Math.round(simulatedSeconds() / 60))} min after ordering, whatever eta_minutes says. That is normal, not an error.`;

export const stageTime = (placedAt: Date, status: (typeof STATUSES)[number], total = simulatedSeconds()) =>
  new Date(placedAt.getTime() + STAGE_AT[status] * total * 1000);

/** Pure: which status should an order placed at `placedAt` have at `now`? */
export function statusAt(placedAt: Date, now: Date, total = simulatedSeconds()) {
  let current: (typeof STATUSES)[number] = "PLACED";
  for (const s of STATUSES) if (now >= stageTime(placedAt, s, total)) current = s;
  const next = STATUSES[STATUSES.indexOf(current) + 1] ?? null;
  return { status: current, next_status: next, next_status_at: next ? stageTime(placedAt, next, total) : null };
}

/** Move an order forward to where it should be now. Safe to call concurrently. */
export async function catchUp(db: Queryable, order: { id: string; status: OrderStatus; placed_at: Date }) {
  if (order.status === "CANCELLED" || order.status === "DELIVERED") return order.status;
  const target = statusAt(order.placed_at, new Date()).status;
  const from = STATUSES.indexOf(order.status);
  const to = STATUSES.indexOf(target);
  if (to <= from) return order.status;

  // Optimistic update: only succeeds if nobody else moved (or cancelled) it meanwhile.
  const res = await db.query("UPDATE orders SET status = $3, updated_at = now() WHERE id = $1 AND status = $2", [
    order.id,
    order.status,
    target,
  ]);
  if (res.rowCount === 1) {
    for (const s of STATUSES.slice(from + 1, to + 1)) {
      await db.query("INSERT INTO order_events (order_id, status, at) VALUES ($1, $2, $3)", [
        order.id,
        s,
        stageTime(order.placed_at, s),
      ]);
    }
    return target;
  }
  const { rows } = await db.query<{ status: OrderStatus }>("SELECT status FROM orders WHERE id = $1", [order.id]);
  return rows[0].status;
}
