// PATCH /api/cart/items/D0001 {"quantity": 2}: set quantity (0 removes).
// DELETE /api/cart/items/D0001: remove.
import { z } from "zod";
import { MAX_QUANTITY, updateCartItem } from "@/lib/commerce/cart";
import { bodyOf, withUser } from "@/lib/http";

type Ctx = { params: Promise<{ dishId: string }> };

export const PATCH = withUser(async (user, req, ctx: Ctx) => {
  const { dishId } = await ctx.params;
  const { quantity } = await bodyOf(req, z.object({ quantity: z.number().int().min(0).max(MAX_QUANTITY) }));
  return updateCartItem(user, dishId, quantity);
});

export const DELETE = withUser(async (user, _req, ctx: Ctx) => {
  const { dishId } = await ctx.params;
  return updateCartItem(user, dishId, 0);
});
