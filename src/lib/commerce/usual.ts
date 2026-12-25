// "My usual": the order somebody repeats most, checked again against today's rules. No AI involved.
import { z } from "zod";
import type { User } from "../auth";
import { query } from "../db";
import { getRestaurant, type Dish } from "./catalog";
import { eatersOf } from "./eaters";
import { checkDish } from "./guardrails";

export const usualSchema = z.object({
  which: z.enum(["most_often", "last"]).default("most_often").describe("most_often = 'my usual'; last = 'same as last time'"),
});
type Which = z.infer<typeof usualSchema>["which"];

export type PastOrder = { restaurant_id: string; placed_at: Date; items: { dish_id: string; quantity: number }[] };

/** The same dishes from the same restaurant count as the same order. Quantities come from the newest one. Newest order first. */
export function pickUsual(orders: PastOrder[], which: Which): { order: PastOrder; times: number } | null {
  const same = new Map<string, { order: PastOrder; times: number }>();
  for (const order of orders) {
    const key = [order.restaurant_id, ...order.items.map((i) => i.dish_id).sort()].join();
    const known = same.get(key);
    if (known) known.times++;
    else same.set(key, { order, times: 1 });
  }
  const all = [...same.values()]; // newest first, so a tie goes to the newest
  return (which === "last" ? all[0] : all.reduce<(typeof all)[0] | undefined>((best, o) => (best && best.times >= o.times ? best : o), undefined)) ?? null;
}

export async function getUsual(user: User, which: Which = "most_often") {
  const orders = await query<PastOrder>(
    `SELECT o.restaurant_id, o.placed_at, json_agg(json_build_object('dish_id', i.dish_id, 'quantity', i.quantity) ORDER BY i.dish_id) AS items
       FROM orders o JOIN order_items i ON i.order_id = o.id
      WHERE o.user_id = $1 AND o.status <> 'CANCELLED'
      GROUP BY o.id ORDER BY o.placed_at DESC LIMIT 50`,
    [user.id],
  );
  const usual = pickUsual(orders, which);
  if (!usual) return { found: false, message: "No past orders yet, so there is no usual. Ask what they would like." };

  const { order, times } = usual;
  const [restaurant, eaters, dishes] = await Promise.all([
    getRestaurant(order.restaurant_id),
    eatersOf(user),
    query<Dish>("SELECT id, name, veg_type, jain_friendly, allergens, price FROM dishes WHERE id = ANY($1)", [order.items.map((i) => i.dish_id)]),
  ]);
  // Things may have changed since: the restaurant closed, the user moved or has a new allergy.
  const shop = restaurant!;
  const closed = !shop.is_open ? `${shop.name} is not accepting orders right now` : shop.city !== user.city ? `${shop.name} doesn't deliver to ${user.city}` : null;
  const items = order.items.map(({ dish_id, quantity }) => {
    const dish = dishes.find((d) => d.id === dish_id)!;
    const problem = closed ?? checkDish(eaters, dish).map((v) => v.message).join("; ");
    return { dish_id, name: dish.name, quantity, price: dish.price, available: !problem, ...(problem && { problem }) };
  });
  return {
    found: true, times, last_ordered_at: order.placed_at.toISOString(),
    restaurant: { id: shop.id, name: shop.name }, items,
    total: items.filter((i) => i.available).reduce((sum, i) => sum + i.price * i.quantity, 0),
  };
}
export type Usual = Awaited<ReturnType<typeof getUsual>>;
