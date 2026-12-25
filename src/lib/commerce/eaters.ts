// Who eats from this cart? Usually only the user. In a group order it is everybody who joined through the link,
// and then every rule (search, menu, cart, preview, order) applies to all of them at once.
import type { PoolClient } from "pg";
import type { User } from "../auth";
import { pool, type Queryable } from "../db";
import type { Diet } from "../validation";
import { combineProfiles } from "./guardrails";

export type Member = { id: string; name: string; diet: Diet; allergens: string[] };
/** The user with the diet and allergies of everybody who eats. `people` is only set for a group. */
export type Eaters = User & { people?: number };

const OPEN = "closed_at IS NULL AND expires_at > now()";

export const membersOf = async (groupId: string, db: Queryable = pool()) =>
  (await db.query<Member>("SELECT id, name, diet, allergens FROM group_members WHERE group_id = $1 ORDER BY joined_at, id", [groupId])).rows;

/** The group order this user has open, or null. `lock` keeps others from joining until the transaction ends. */
export async function openGroupOf(user: User, db: Queryable = pool(), lock = false) {
  const { rows } = await db.query<{ id: string; code: string; host_name: string }>(
    `SELECT id, code, host_name FROM group_orders WHERE host_id = $1 AND ${OPEN}${lock ? " FOR UPDATE" : ""}`, [user.id]);
  return rows[0] ?? null;
}

export async function eatersOf(user: User, db: Queryable = pool(), lock = false): Promise<Eaters> {
  const group = await openGroupOf(user, db, lock);
  const members = group ? await membersOf(group.id, db) : [];
  return members.length ? { ...user, ...combineProfiles([user, ...members]), people: members.length + 1 } : user;
}

// ---------- who pays for what ----------

type Line = { dish_id: string; name: string; price: number; quantity: number };
export type Pick = { member_id: string; dish_id: string; quantity: number };
export type Share = { member_id: string | null; name: string; items: Line[]; amount: number };

/** Everybody pays for what they picked. The host pays for the rest. The shares always add up to the bill. */
export function splitBill(lines: Line[], picks: Pick[], members: { id: string; name: string }[], hostName: string): Share[] {
  const left = new Map(lines.map((l) => [l.dish_id, l.quantity]));
  const share = (member_id: string | null, name: string, wanted: (l: Line) => number): Share => {
    const items = lines.flatMap(({ dish_id, name: dish, price }) => {
      const line = { dish_id, name: dish, price, quantity: 0 };
      // The host may have lowered a quantity after a friend picked it, so nobody gets more than what is left.
      line.quantity = Math.min(wanted(line), left.get(dish_id)!);
      left.set(dish_id, left.get(dish_id)! - line.quantity);
      return line.quantity ? [line] : [];
    });
    return { member_id, name, items, amount: items.reduce((sum, i) => sum + i.price * i.quantity, 0) };
  };
  const friends = members.map((m) => share(m.id, m.name, (l) => picks.find((p) => p.member_id === m.id && p.dish_id === l.dish_id)?.quantity ?? 0));
  return [share(null, hostName, () => Infinity), ...friends];
}

export async function sharesOf(group: { id: string; host_name: string }, lines: Line[], members: Member[], db: Queryable = pool()) {
  const { rows } = await db.query<Pick>(
    "SELECT p.member_id, p.dish_id, p.quantity FROM group_picks p JOIN group_members m ON m.id = p.member_id WHERE m.group_id = $1", [group.id]);
  return splitBill(lines, rows, members, group.host_name);
}

/** Part of placing an order: the group is done, and who had what is kept. */
export async function closeWithOrder(db: PoolClient, user: User, orderId: string, lines: Line[]) {
  const group = await openGroupOf(user, db);
  if (!group) return;
  const shares = await sharesOf(group, lines, await membersOf(group.id, db), db);
  await db.query("UPDATE group_orders SET order_id = $2, shares = $3, closed_at = now() WHERE id = $1", [group.id, orderId, JSON.stringify(shares)]);
}
