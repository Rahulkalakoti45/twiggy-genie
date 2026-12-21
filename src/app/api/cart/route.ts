// GET /api/cart: view cart.   DELETE /api/cart: empty it.
import { clearCart, viewCart } from "@/lib/commerce/cart";
import { withUser } from "@/lib/http";

export const GET = withUser(async (user) => viewCart(user));
export const DELETE = withUser(async (user) => clearCart(user));
