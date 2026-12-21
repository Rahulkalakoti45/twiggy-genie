// POST /api/orders/preview: returns the final cart, total, ETA and a confirmation_id.
import { previewOrder } from "@/lib/commerce/orders";
import { withUser } from "@/lib/http";

export const POST = withUser(async (user) => previewOrder(user));
