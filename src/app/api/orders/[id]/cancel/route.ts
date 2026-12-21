// POST /api/orders/<id>/cancel: only while PLACED or ACCEPTED.
import { cancelOrder } from "@/lib/commerce/orders";
import { withUser } from "@/lib/http";

export const POST = withUser(async (user, _req, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  return cancelOrder(user, id);
});
