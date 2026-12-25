// preview_order → place_order → track_order / cancel_order.
//
// THE KEY RULE (M3): place_order never succeeds without a valid, unexpired, unused
// confirmation id from preview_order, created for THIS user and THIS exact cart.
// It's enforced here in code, inside a database transaction, not by asking the LLM
// nicely. A prompt-injected or confused model can call place_order directly, and
// the server still says no.
import { createHash, randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import type { User } from "../auth";
import { pool, transaction, type Queryable } from "../db";
import { loadCart } from "./cart";
import { closeWithOrder, eatersOf, type Eaters } from "./eaters";
import { CommerceError } from "./errors";
import { distanceKm, etaMinutes } from "./eta";
import { checkDish, HIGH_VALUE_THRESHOLD } from "./guardrails";
import { catchUp, simulationNote, statusAt, type OrderStatus } from "./simulator";

const DELIVERY_FEE = 0; // free delivery keeps "under ₹300" meaning the total the user pays
const CANCELLABLE: OrderStatus[] = ["PLACED", "ACCEPTED"]; // once the kitchen starts, no cancelling

function confirmationTtlSeconds(): number {
  const s = Number(process.env.CONFIRMATION_TTL_SECONDS);
  return Number.isFinite(s) && s > 0 ? s : 600;
}

type Cart = Awaited<ReturnType<typeof loadCart>>;

/** Fingerprint of exactly what the user agreed to: restaurant, dishes, quantities, prices, address. */
function cartHash(cart: Cart, address: string): string {
  const canonical = JSON.stringify({
    restaurant: cart.restaurant?.id ?? null,
    items: cart.items.map((i) => [i.id, i.quantity, i.price]).sort(),
    address,
  });
  return createHash("sha256").update(canonical).digest("hex");
}

/** Checks shared by preview and place. Re-run at place time because the profile or restaurant may have changed. */
function assertOrderable(user: Eaters, cart: Cart) {
  if (!cart.restaurant || !cart.items.length) throw new CommerceError("CART_EMPTY", "Your cart is empty", 409);
  if (!cart.restaurant.is_open) {
    throw new CommerceError("RESTAURANT_CLOSED", `${cart.restaurant.name} is not accepting orders right now`, 409);
  }
  if (cart.restaurant.city !== user.city) {
    throw new CommerceError("OUT_OF_DELIVERY_AREA", `${cart.restaurant.name} doesn't deliver to ${user.city}`, 409);
  }
  const problems = cart.items.flatMap((i) => checkDish(user, i).map((v) => ({ dish_id: i.id, ...v })));
  if (problems.length) {
    const who = user.people ? "everyone sharing this order" : "your diet or allergies";
    throw new CommerceError("CART_HAS_UNSAFE_ITEMS", `Not safe for ${who}: ${problems.map((p) => p.message).join("; ")}. Remove it first`, 422, {
      violations: problems,
    });
  }
}

function summarize(user: User, cart: Cart) {
  const r = cart.restaurant!;
  const itemsTotal = cart.items.reduce((s, i) => s + i.price * i.quantity, 0);
  return {
    restaurant: { id: r.id, name: r.name },
    items: cart.items.map((i) => ({ dish_id: i.id, name: i.name, price: i.price, quantity: i.quantity, line_total: i.price * i.quantity })),
    items_total: itemsTotal,
    delivery_fee: DELIVERY_FEE,
    total: itemsTotal + DELIVERY_FEE,
    eta_minutes: etaMinutes(Math.max(...cart.items.map((i) => i.prep_minutes)), distanceKm(r, user)),
    address: user.address,
  };
}

export async function previewOrder(user: User) {
  const [cart, eaters] = await Promise.all([loadCart(user), eatersOf(user)]);
  assertOrderable(eaters, cart);
  const summary = summarize(user, cart);
  const id = "cnf_" + randomBytes(16).toString("base64url");
  const expiresAt = new Date(Date.now() + confirmationTtlSeconds() * 1000);
  await pool().query(
    "INSERT INTO order_confirmations (id, user_id, cart_hash, total, expires_at) VALUES ($1, $2, $3, $4, $5)",
    [id, user.id, cartHash(cart, user.address), summary.total, expiresAt],
  );
  const highValue = summary.total > HIGH_VALUE_THRESHOLD;
  const overBudget = summary.total > user.default_budget;
  const tellBudget = overBudget ? ` Tell them ₹${summary.total} is over their usual ₹${user.default_budget} budget.` : "";
  return {
    confirmation_id: id,
    expires_at: expiresAt.toISOString(),
    ...summary,
    ...(eaters.people && { shared_by: eaters.people }),
    budget: user.default_budget,
    over_budget: overBudget,
    requires_high_value_ack: highValue,
    next_step: highValue
      ? `Show this preview.${tellBudget} The total is above ₹${HIGH_VALUE_THRESHOLD}, so ask the user to confirm the amount explicitly, then call place_order with confirmation_id and high_value_ack: true.`
      : `Show this preview.${tellBudget} Wait for the user to say yes, then call place_order with this confirmation_id.`,
  };
}

export const placeOrderSchema = z.object({
  confirmation_id: z.string().min(1).describe("The id returned by preview_order"),
  high_value_ack: z.boolean().default(false)
    .describe(`Set true only after the user explicitly re-confirmed a total above ₹${HIGH_VALUE_THRESHOLD}`),
});

export async function placeOrder(user: User, input: z.infer<typeof placeOrderSchema>) {
  const placed = await transaction(async (db) => {
    // Lock the confirmation row so two simultaneous place_order calls can't both use it.
    const { rows } = await db.query<{ cart_hash: string; total: number; expires_at: Date; used_at: Date | null }>(
      "SELECT cart_hash, total, expires_at, used_at FROM order_confirmations WHERE id = $1 AND user_id = $2 FOR UPDATE",
      [input.confirmation_id, user.id], // another user's id simply isn't found
    );
    const cnf = rows[0];
    if (!cnf) {
      throw new CommerceError("CONFIRMATION_INVALID", "Unknown confirmation id. Call preview_order, show it to the user, and wait for yes.", 403);
    }
    if (cnf.used_at) throw new CommerceError("CONFIRMATION_USED", "This confirmation id was already used for an order", 409);
    if (cnf.expires_at.getTime() <= Date.now()) {
      throw new CommerceError("CONFIRMATION_EXPIRED", "This confirmation has expired. Call preview_order again and re-confirm with the user.", 410);
    }

    await db.query("SELECT 1 FROM carts WHERE user_id = $1 FOR UPDATE", [user.id]);
    const cart = await loadCart(user, db);
    if (cartHash(cart, user.address) !== cnf.cart_hash) {
      throw new CommerceError("CART_CHANGED", "The cart or address changed after the preview. Call preview_order again and re-confirm.", 409);
    }
    assertOrderable(await eatersOf(user, db, true), cart); // locked: nobody can join between this check and the order
    const summary = summarize(user, cart);
    if (summary.total > HIGH_VALUE_THRESHOLD && !input.high_value_ack) {
      throw new CommerceError(
        "HIGH_VALUE_CONFIRMATION_REQUIRED",
        `Total ₹${summary.total} is above ₹${HIGH_VALUE_THRESHOLD}. Ask the user to confirm this amount, then retry with high_value_ack: true.`,
        409,
        { total: summary.total },
      );
    }

    const { rows: orderRows } = await db.query<{ id: string }>(
      `INSERT INTO orders (user_id, restaurant_id, confirmation_id, items_total, delivery_fee, total, address, eta_minutes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [user.id, summary.restaurant.id, input.confirmation_id, summary.items_total, summary.delivery_fee,
       summary.total, summary.address, summary.eta_minutes],
    );
    const orderId = orderRows[0].id;
    for (const i of summary.items) {
      await db.query("INSERT INTO order_items (order_id, dish_id, name, price, quantity) VALUES ($1, $2, $3, $4, $5)", [
        orderId, i.dish_id, i.name, i.price, i.quantity,
      ]);
    }
    await db.query("INSERT INTO order_events (order_id, status) VALUES ($1, 'PLACED')", [orderId]);
    await db.query("UPDATE order_confirmations SET used_at = now() WHERE id = $1", [input.confirmation_id]);
    await closeWithOrder(db, user, orderId, summary.items); // before the cart is emptied: it says who had what
    await db.query("DELETE FROM cart_items WHERE user_id = $1", [user.id]);
    await db.query("UPDATE carts SET restaurant_id = NULL, updated_at = now() WHERE user_id = $1", [user.id]);
    return orderId;
  });
  return getOrder(user, placed);
}

// ---------------- reading & cancelling ----------------

type OrderRow = {
  id: string; restaurant_id: string; restaurant_name: string; status: OrderStatus; items_total: number;
  delivery_fee: number; total: number; address: string; eta_minutes: number; placed_at: Date;
};

const ORDER_SELECT = `SELECT o.id, o.restaurant_id, r.name AS restaurant_name, o.status, o.items_total, o.delivery_fee,
  o.total, o.address, o.eta_minutes, o.placed_at FROM orders o JOIN restaurants r ON r.id = o.restaurant_id`;

const uuid = z.uuid();

async function findOrder(db: Queryable, user: User, orderId: string, lock = false) {
  if (!uuid.safeParse(orderId).success) throw new CommerceError("ORDER_NOT_FOUND", "No such order", 404);
  const { rows } = await db.query<OrderRow>(
    `${ORDER_SELECT} WHERE o.id = $1 AND o.user_id = $2${lock ? " FOR UPDATE OF o" : ""}`,
    [orderId, user.id], // user_id filter = you can only see your own orders
  );
  if (!rows[0]) throw new CommerceError("ORDER_NOT_FOUND", "No such order", 404);
  return rows[0];
}

async function orderView(db: Queryable, o: OrderRow) {
  const [items, events] = await Promise.all([
    db.query("SELECT dish_id, name, price, quantity FROM order_items WHERE order_id = $1 ORDER BY dish_id", [o.id]),
    db.query<{ status: string; at: Date }>("SELECT status, at FROM order_events WHERE order_id = $1 ORDER BY at, id", [o.id]),
  ]);
  const sim = o.status === "CANCELLED" || o.status === "DELIVERED" ? null : statusAt(o.placed_at, new Date());
  return {
    order_id: o.id,
    status: o.status,
    restaurant: { id: o.restaurant_id, name: o.restaurant_name },
    items: items.rows,
    items_total: o.items_total,
    delivery_fee: o.delivery_fee,
    total: o.total,
    address: o.address,
    eta_minutes: o.eta_minutes,
    placed_at: o.placed_at.toISOString(),
    timeline: events.rows.map((e) => ({ status: e.status, at: e.at.toISOString() })),
    next_status: sim?.next_status ?? null,
    next_status_at: sim?.next_status_at?.toISOString() ?? null,
    can_cancel: CANCELLABLE.includes(o.status),
    simulation_note: simulationNote(),
  };
}

export async function getOrder(user: User, orderId: string) {
  const db = pool();
  const o = await findOrder(db, user, orderId);
  o.status = await catchUp(db, o);
  return orderView(db, o);
}

export async function listOrders(user: User, limit = 10) {
  const db = pool();
  const { rows } = await db.query<OrderRow>(
    `${ORDER_SELECT} WHERE o.user_id = $1 ORDER BY o.placed_at DESC LIMIT $2`,
    [user.id, limit],
  );
  for (const o of rows) o.status = await catchUp(db, o);
  return { orders: await Promise.all(rows.map((o) => orderView(db, o))) };
}

export async function cancelOrder(user: User, orderId: string) {
  return transaction(async (db: PoolClient) => {
    const o = await findOrder(db, user, orderId, true);
    o.status = await catchUp(db, o);
    if (!CANCELLABLE.includes(o.status)) {
      throw new CommerceError("CANNOT_CANCEL", `Order is ${o.status}; it can only be cancelled before the kitchen starts preparing`, 409, {
        status: o.status,
      });
    }
    await db.query("UPDATE orders SET status = 'CANCELLED', updated_at = now() WHERE id = $1", [o.id]);
    await db.query("INSERT INTO order_events (order_id, status) VALUES ($1, 'CANCELLED')", [o.id]);
    o.status = "CANCELLED";
    return orderView(db, o);
  });
}
