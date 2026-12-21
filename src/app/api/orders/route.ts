// GET /api/orders: your recent orders.
// POST /api/orders {"confirmation_id": "cnf_…", "high_value_ack": false}: place the order.
import { listOrders, placeOrder, placeOrderSchema } from "@/lib/commerce/orders";
import { bodyOf, withUser } from "@/lib/http";

export const GET = withUser(async (user) => listOrders(user));

export const POST = withUser(async (user, req) => {
  const order = await placeOrder(user, await bodyOf(req, placeOrderSchema));
  return Response.json(order, { status: 201 });
});
