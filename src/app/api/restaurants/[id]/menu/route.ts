// GET /api/restaurants/R001/menu: every dish, marked allowed/blocked for the caller.
import { getMenu } from "@/lib/commerce/catalog";
import { withUser } from "@/lib/http";

export const GET = withUser(async (user, _req, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  return getMenu(user, id);
});
