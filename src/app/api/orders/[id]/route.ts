// GET /api/orders/<id>: track one order (status, timeline, next status and when).
import { getOrder } from "@/lib/commerce/orders";
import { withUser } from "@/lib/http";

export const GET = withUser(async (user, _req, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  return getOrder(user, id);
});
