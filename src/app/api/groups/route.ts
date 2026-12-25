// POST /api/groups {"name"}: open a group order (or get the open one). Friends join at /g/<code>.
// GET /api/groups: the open group order (or the one just ordered) and the shared cart. DELETE: close it without ordering.
import { viewCart } from "@/lib/commerce/cart";
import { closeGroup, currentGroup, openGroup, openSchema } from "@/lib/commerce/groups";
import { bodyOf, withUser } from "@/lib/http";

export const POST = withUser(async (user, req) => ({ group: await openGroup(user, (await bodyOf(req, openSchema)).name) }));

export const GET = withUser(async (user) => {
  const [group, cart] = await Promise.all([currentGroup(user), viewCart(user)]);
  return { group, cart };
});

export const DELETE = withUser(async (user) => {
  await closeGroup(user);
  return { group: null };
});
