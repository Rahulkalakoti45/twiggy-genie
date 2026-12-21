// POST /api/cart/items {"dish_id": "D0001", "quantity": 1, "replace_cart": false}
import { addToCart, addToCartSchema } from "@/lib/commerce/cart";
import { bodyOf, withUser } from "@/lib/http";

export const POST = withUser(async (user, req) => {
  const body = await bodyOf(req, addToCartSchema);
  return addToCart(user, body.dish_id, body.quantity, body.replace_cart);
});
