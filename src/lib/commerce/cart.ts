// One cart per user; a cart holds dishes from ONE restaurant (like real food apps).
// Every write runs in a transaction and locks the user's cart row, so two
// simultaneous requests can't corrupt it.
import type { PoolClient } from "pg";
import { z } from "zod";
import type { User } from "../auth";
import { pool, transaction, type Queryable } from "../db";
import { getDish, getRestaurant, type Dish } from "./catalog";
import { CommerceError } from "./errors";
import { distanceKm, etaMinutes } from "./eta";
import { eatersOf } from "./eaters";
import { checkDish, HIGH_VALUE_THRESHOLD } from "./guardrails";

export const MAX_QUANTITY = 50;

export const addToCartSchema = z.object({
  dish_id: z.string().min(1).describe("Dish id from search_restaurants or get_menu, e.g. D0001"),
  quantity: z.number().int().min(1).max(MAX_QUANTITY).default(1),
  replace_cart: z.boolean().default(false)
    .describe("Only after the user agreed to drop their cart from another restaurant"),
});

type CartRow = Dish & { quantity: number };

/** Read the cart (works inside or outside a transaction). */
export async function loadCart(user: User, db: Queryable = pool()) {
  const head = await db.query<{ restaurant_id: string | null }>(
    "SELECT restaurant_id FROM carts WHERE user_id = $1",
    [user.id],
  );
  const restaurantId = head.rows[0]?.restaurant_id ?? null;
  const { rows: items } = await db.query<CartRow>(
    `SELECT d.id, d.restaurant_id, d.name, d.veg_type, d.jain_friendly, d.spice_level, d.allergens,
            d.price, d.prep_minutes, d.rating::float8 AS rating, ci.quantity
       FROM cart_items ci JOIN dishes d ON d.id = ci.dish_id
      WHERE ci.user_id = $1
      ORDER BY d.id`,
    [user.id],
  );
  const restaurant = restaurantId && items.length ? await getRestaurant(restaurantId, db) : null;
  return { restaurant, items };
}

/** The cart as tools and the UI see it. */
export async function viewCart(user: User, db: Queryable = pool()) {
  const { restaurant, items } = await loadCart(user, db);
  if (!restaurant || !items.length) {
    return { empty: true, restaurant: null, items: [], item_count: 0, items_total: 0, budget: user.default_budget };
  }
  const km = distanceKm(restaurant, user);
  const itemsTotal = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
  return {
    empty: false,
    restaurant: { id: restaurant.id, name: restaurant.name, accepting_orders: restaurant.is_open },
    items: items.map((i) => ({
      dish_id: i.id,
      name: i.name,
      price: i.price,
      quantity: i.quantity,
      line_total: i.price * i.quantity,
      veg_type: i.veg_type,
      jain_friendly: i.jain_friendly,
      spice_level: i.spice_level,
      allergens: i.allergens,
    })),
    item_count: items.reduce((n, i) => n + i.quantity, 0),
    items_total: itemsTotal,
    eta_minutes: etaMinutes(Math.max(...items.map((i) => i.prep_minutes)), km),
    budget: user.default_budget,
    over_budget: itemsTotal > user.default_budget,
    above_high_value_threshold: itemsTotal > HIGH_VALUE_THRESHOLD,
  };
}

/** Lock (creating if needed) the user's cart row for the rest of the transaction. */
export async function lockCart(db: PoolClient, userId: string) {
  await db.query("INSERT INTO carts (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING", [userId]);
  const { rows } = await db.query<{ restaurant_id: string | null }>(
    "SELECT restaurant_id FROM carts WHERE user_id = $1 FOR UPDATE",
    [userId],
  );
  const { rows: count } = await db.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM cart_items WHERE user_id = $1",
    [userId],
  );
  return { restaurantId: rows[0].restaurant_id, itemCount: count[0].n };
}

async function touch(db: PoolClient, userId: string, restaurantId: string | null) {
  await db.query("UPDATE carts SET restaurant_id = $2, updated_at = now() WHERE user_id = $1", [userId, restaurantId]);
}

function assertQuantity(quantity: number, min: number) {
  if (!Number.isInteger(quantity) || quantity < min || quantity > MAX_QUANTITY) {
    throw new CommerceError("INVALID_QUANTITY", `Quantity must be between ${min} and ${MAX_QUANTITY}`, 400);
  }
}

/** Finds the dish and refuses it if it can't be sold to this user. Guardrails in code, not in a prompt. */
async function assertAddable(user: User, dishId: string, db: Queryable) {
  const dish = await getDish(dishId.trim().toUpperCase(), db);
  if (!dish) throw new CommerceError("DISH_NOT_FOUND", `No dish with id ${dishId}`, 404);
  const restaurant = (await getRestaurant(dish.restaurant_id, db))!;
  if (!restaurant.is_open) {
    throw new CommerceError("RESTAURANT_CLOSED", `${restaurant.name} is not accepting orders right now`, 409);
  }
  if (restaurant.city !== user.city) {
    throw new CommerceError("OUT_OF_DELIVERY_AREA", `${restaurant.name} is in ${restaurant.city}; your address is in ${user.city}`, 409);
  }
  const violations = checkDish(await eatersOf(user, db), dish);
  if (violations.length) {
    const allergen = violations.find((v) => v.code === "ALLERGEN");
    throw new CommerceError(
      allergen ? "ALLERGEN_VIOLATION" : "DIET_VIOLATION",
      `Blocked for your safety: ${violations.map((v) => v.message).join("; ")}`,
      422,
      { dish_id: dish.id, violations },
    );
  }
  return dish;
}

/** Adds to the cart inside the caller's transaction. */
export async function putInCart(db: PoolClient, user: User, dishId: string, quantity: number, replaceCart = false) {
  assertQuantity(quantity, 1);
  const dish = await assertAddable(user, dishId, db);
  const cart = await lockCart(db, user.id);
  if (cart.itemCount > 0 && cart.restaurantId !== dish.restaurant_id) {
    if (!replaceCart) {
      throw new CommerceError(
        "CART_HAS_OTHER_RESTAURANT",
        "Your cart has items from another restaurant. Ask the user, then retry with replace_cart: true to start a new cart.",
        409,
        { cart_restaurant_id: cart.restaurantId },
      );
    }
    await db.query("DELETE FROM cart_items WHERE user_id = $1", [user.id]);
  }
  const { rows } = await db.query<{ quantity: number }>(
    `INSERT INTO cart_items (user_id, dish_id, quantity) VALUES ($1, $2, $3)
     ON CONFLICT (user_id, dish_id) DO UPDATE SET quantity = cart_items.quantity + EXCLUDED.quantity
     RETURNING quantity`,
    [user.id, dish.id, quantity],
  ).catch((err) => {
    if (err?.code === "23514") throw new CommerceError("INVALID_QUANTITY", `At most ${MAX_QUANTITY} of one dish`, 400);
    throw err;
  });
  await touch(db, user.id, dish.restaurant_id);
  return { dish_id: dish.id, name: dish.name, quantity_now: rows[0].quantity };
}

export const addToCart = (user: User, dishId: string, quantity = 1, replaceCart = false) =>
  transaction(async (db) => {
    const added = await putInCart(db, user, dishId, quantity, replaceCart);
    return { added, cart: await viewCart(user, db) };
  });

/** Sets an item's quantity inside the caller's transaction; 0 removes it. */
export async function setInCart(db: PoolClient, user: User, dishId: string, quantity: number) {
  assertQuantity(quantity, 0);
  const id = dishId.trim().toUpperCase();
  const cart = await lockCart(db, user.id);
  const res =
    quantity === 0
      ? await db.query("DELETE FROM cart_items WHERE user_id = $1 AND dish_id = $2", [user.id, id])
      : await db.query("UPDATE cart_items SET quantity = $3 WHERE user_id = $1 AND dish_id = $2", [user.id, id, quantity]);
  if (res.rowCount === 0) throw new CommerceError("NOT_IN_CART", `Dish ${id} is not in your cart`, 404);
  const empty = quantity === 0 && cart.itemCount === 1;
  await touch(db, user.id, empty ? null : cart.restaurantId);
}

/** Set an item's quantity ("make it two"); 0 removes it. */
export const updateCartItem = (user: User, dishId: string, quantity: number) =>
  transaction(async (db) => {
    await setInCart(db, user, dishId, quantity);
    return { cart: await viewCart(user, db) };
  });

export async function clearCart(user: User) {
  await transaction(async (db) => {
    await lockCart(db, user.id);
    await db.query("DELETE FROM cart_items WHERE user_id = $1", [user.id]);
    await touch(db, user.id, null);
  });
  return { cart: await viewCart(user) };
}
