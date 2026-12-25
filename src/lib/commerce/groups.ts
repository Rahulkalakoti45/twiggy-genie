// Group orders by shared link. The host's cart is the shared cart. Friends need no account: the link lets them
// join and add dishes, a cookie remembers who they are, and only the host can place the order.
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { USER_COLUMNS, type User } from "../auth";
import { query, transaction } from "../db";
import { allergensSchema, dietSchema } from "../validation";
import { loadCart, putInCart, setInCart, lockCart } from "./cart";
import { getMenu } from "./catalog";
import { membersOf, openGroupOf, sharesOf, type Member, type Share } from "./eaters";
import { CommerceError } from "./errors";
import { checkDish, combineProfiles } from "./guardrails";
import { getOrder } from "./orders";
import { searchRestaurants, searchSchema } from "./search";

const MAX_MEMBERS = 11; // twelve people with the host
const MAX_PER_DISH = 10; // for one friend, so a stranger with the link can't fill the cart

/** Names are shown to others and read by AI assistants, so: letters only, and short. */
const nameSchema = z.string().trim().min(1).max(24).regex(/^[\p{L}\p{M} .'’-]+$/u, "Use letters only");
export const openSchema = z.object({ name: nameSchema.optional() });
export const joinSchema = z.object({ name: nameSchema, diet: dietSchema, allergens: allergensSchema.default([]) });
export const pickSchema = z.object({ dish_id: z.string().min(1).max(20), quantity: z.number().int().min(0).max(MAX_PER_DISH) });

type Group = { id: string; code: string; host_id: string; host_name: string; order_id: string | null; shares: Share[] | null; open: boolean };

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

async function findGroup(code: string): Promise<{ group: Group; host: User }> {
  const rows = await query<Group>(
    "SELECT id, code, host_id, host_name, order_id, shares, (closed_at IS NULL AND expires_at > now()) AS open FROM group_orders WHERE code = $1", [code]);
  if (!rows[0]) throw new CommerceError("GROUP_NOT_FOUND", "This link doesn't belong to a group order", 404);
  const [host] = await query<User>(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [rows[0].host_id]);
  return { group: rows[0], host };
}

const mustBeOpen = (group: { open: boolean; order_id: string | null }) => {
  if (!group.open) throw new CommerceError("GROUP_CLOSED", group.order_id ? "This group has already ordered" : "This group order is closed", 409);
};

// ---------- the host ----------

/** Opens a group order, or returns the one that is already open. */
export async function openGroup(user: User, name?: string) {
  const code = randomBytes(9).toString("base64url"); // 72 random bits: nobody guesses a link
  await transaction(async (db) => {
    await db.query("UPDATE group_orders SET closed_at = expires_at WHERE host_id = $1 AND closed_at IS NULL AND expires_at <= now()", [user.id]);
    await db.query(
      `INSERT INTO group_orders (code, host_id, host_name) VALUES ($1, $2, $3)
       ON CONFLICT (host_id) WHERE closed_at IS NULL DO NOTHING`, [code, user.id, name ?? user.name]);
  });
  return (await groupOf(user))!;
}

/** Closes it without ordering. The cart stays, and only the host's own diet and allergies count again. */
export async function closeGroup(user: User) {
  await query("UPDATE group_orders SET closed_at = now() WHERE host_id = $1 AND closed_at IS NULL", [user.id]);
}

/** The host's open group order, or null. */
export async function groupOf(user: User) {
  const open = await openGroupOf(user);
  return open ? viewGroup({ ...open, order_id: null, shares: null, open: true }, user) : null;
}

/** For the web app: the open group, or the one the latest order came from, so the host still sees who owes what. */
export async function currentGroup(user: User) {
  const rows = await query<Group>(
    `SELECT id, code, host_id, host_name, order_id, shares, closed_at IS NULL AS open FROM group_orders
      WHERE host_id = $1 AND ((closed_at IS NULL AND expires_at > now())
         OR order_id = (SELECT id FROM orders WHERE user_id = $1 AND status <> 'CANCELLED' ORDER BY placed_at DESC LIMIT 1))
      ORDER BY closed_at NULLS FIRST LIMIT 1`, [user.id]);
  return rows[0] ? viewGroup(rows[0], user) : null;
}

// ---------- what everybody at the table sees ----------

async function viewGroup(group: Omit<Group, "host_id">, host: User) {
  const [members, cart] = await Promise.all([membersOf(group.id), loadCart(host)]);
  const lines = group.open ? cart.items.map((i) => ({ dish_id: i.id, name: i.name, price: i.price, quantity: i.quantity })) : [];
  const shares = group.shares ?? (await sharesOf(group, lines, members));
  const everyone: Member[] = [{ id: "host", name: group.host_name, diet: host.diet, allergens: host.allergens }, ...members];
  const needs = combineProfiles(everyone);
  const order = group.order_id ? await getOrder(host, group.order_id) : null;
  return {
    code: group.code, host_name: group.host_name, city: host.city,
    status: group.open ? "open" as const : order ? "ordered" as const : "closed" as const,
    people: everyone.map(({ id, name, diet, allergens }) => {
      const { items, amount } = shares.find((s) => (s.member_id ?? "host") === id) ?? { items: [], amount: 0 };
      return { id, name, diet, allergens, items, amount };
    }),
    /** What the food must be, so that everybody can eat all of it. */
    needs,
    restaurant: order?.restaurant ?? (group.open && cart.restaurant ? { id: cart.restaurant.id, name: cart.restaurant.name } : null),
    total: order?.total ?? lines.reduce((sum, l) => sum + l.price * l.quantity, 0),
    /** Dishes that stopped being safe because somebody joined later. They can't be ordered. */
    unsafe: group.open ? cart.items.flatMap((i) => checkDish({ ...needs, people: everyone.length }, i).map((v) => v.message)) : [],
    order: order && { status: order.status, eta_minutes: order.eta_minutes, next_status_at: order.next_status_at },
  };
}
export type GroupView = Awaited<ReturnType<typeof viewGroup>>;

// ---------- friends with the link ----------

export const seatCookie = (code: string) => `tg_seat_${code}`;

async function seatOf(group: Group, key: string | null): Promise<Member | null> {
  if (!key) return null;
  const rows = await query<Member>("SELECT id, name, diet, allergens FROM group_members WHERE group_id = $1 AND key_hash = $2", [group.id, sha256(key)]);
  return rows[0] ?? null;
}

export async function readGroup(code: string, key: string | null) {
  const { group, host } = await findGroup(code);
  const [view, seat] = await Promise.all([viewGroup(group, host), seatOf(group, key)]);
  return { group: view, you: seat?.id ?? null, host_id: host.id };
}

/** Returns the new member's secret key. Only its hash is saved. */
export async function joinGroup(code: string, who: z.infer<typeof joinSchema>): Promise<string> {
  const { group } = await findGroup(code);
  const key = randomBytes(24).toString("base64url");
  await transaction(async (db) => {
    // The lock makes a join and an order wait for each other, so no order can miss a new allergy.
    const { rows } = await db.query<{ open: boolean; order_id: string | null }>(
      "SELECT (closed_at IS NULL AND expires_at > now()) AS open, order_id FROM group_orders WHERE id = $1 FOR UPDATE", [group.id]);
    mustBeOpen(rows[0]);
    if ((await membersOf(group.id, db)).length >= MAX_MEMBERS) throw new CommerceError("GROUP_FULL", `A group can have at most ${MAX_MEMBERS + 1} people`, 409);
    await db.query("INSERT INTO group_members (group_id, key_hash, name, diet, allergens) VALUES ($1, $2, $3, $4, $5)",
      [group.id, sha256(key), who.name, who.diet, who.allergens]);
  });
  return key;
}

async function mySeat(code: string, key: string | null) {
  const { group, host } = await findGroup(code);
  mustBeOpen(group);
  const seat = await seatOf(group, key);
  if (!seat) throw new CommerceError("NOT_IN_GROUP", "Join this group order first", 403);
  return { group, host, seat };
}

/** Dishes safe for everybody. The first dish decides the restaurant; until then there are two from each. */
export async function groupMenu(code: string, key: string | null) {
  const { host } = await mySeat(code, key);
  const { restaurant } = await loadCart(host);
  if (restaurant) {
    const { dishes } = await getMenu(host, restaurant.id);
    return { restaurant: restaurant.name, dishes: dishes.filter((d) => d.allowed_for_you).map((d) => ({ ...d, restaurant: restaurant.name })) };
  }
  const { restaurants } = await searchRestaurants(host, searchSchema.parse({ limit: 20 }));
  return { restaurant: null, dishes: restaurants.flatMap((r) => r.top_dishes.slice(0, 2).map((d) => ({ ...d, restaurant: r.name }))) };
}

/** "I want two of these": sets one friend's quantity and changes the shared cart by the difference. */
export async function setPick(code: string, key: string | null, { dish_id, quantity }: z.infer<typeof pickSchema>) {
  const { group, host, seat } = await mySeat(code, key);
  const id = dish_id.trim().toUpperCase();
  await transaction(async (db) => {
    await lockCart(db, host.id); // two quick clicks wait for each other
    const cart = await loadCart(host, db);
    const inCart = cart.items.find((i) => i.id === id)?.quantity ?? 0;
    const shares = await sharesOf(group, cart.items.map((i) => ({ dish_id: i.id, name: i.name, price: i.price, quantity: i.quantity })), await membersOf(group.id, db), db);
    const mine = shares.find((s) => s.member_id === seat.id)?.items.find((i) => i.dish_id === id)?.quantity ?? 0;
    if (quantity > mine) await putInCart(db, host, id, quantity - mine);
    if (quantity < mine) await setInCart(db, host, id, inCart - (mine - quantity)); // at 0 the pick goes with the cart line
    if (quantity === 0) await db.query("DELETE FROM group_picks WHERE member_id = $1 AND dish_id = $2", [seat.id, id]);
    else {
      await db.query(
        `INSERT INTO group_picks (member_id, user_id, dish_id, quantity) VALUES ($1, $2, $3, $4)
         ON CONFLICT (member_id, dish_id) DO UPDATE SET quantity = EXCLUDED.quantity`, [seat.id, host.id, id, quantity]);
    }
  });
  return (await readGroup(code, key)).group;
}
