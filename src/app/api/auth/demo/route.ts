// POST /api/auth/demo {"diet","allergens","city","budget"}: "Try it without an account".
// Creates a fresh guest and logs the browser in, so two visitors never share a cart.
import { createSession, sessionCookie } from "@/lib/auth";
import { bodyOf, route } from "@/lib/http";
import { createGuest, publicUser } from "@/lib/users";
import { evalProfileSchema } from "@/lib/validation";

export const POST = route(async (req) => {
  const user = await createGuest(await bodyOf(req, evalProfileSchema), "Guest");
  const { token, expiresAt } = await createSession(user.id);
  return Response.json({ user: publicUser(user) }, { status: 201, headers: { "Set-Cookie": sessionCookie(token, expiresAt) } });
});
