// POST /api/auth/demo {"diet","allergens","city","budget"}: "Try it without an account".
// Creates a fresh guest and logs the browser in, so two visitors never share a cart.
import { createSession, sessionCookie } from "@/lib/auth";
import { parseBody } from "@/lib/http";
import { createUser, evalEmail, publicUser } from "@/lib/users";
import { evalProfileSchema } from "@/lib/validation";

export async function POST(req: Request) {
  const { data, error } = await parseBody(req, evalProfileSchema);
  if (error) return error;
  const user = await createUser({
    email: evalEmail(), passwordHash: null, name: "Guest",
    diet: data.diet, allergens: data.allergens, city: data.city, defaultBudget: data.budget, isEval: true,
  });
  const { token, expiresAt } = await createSession(user.id);
  return Response.json({ user: publicUser(user) }, { status: 201, headers: { "Set-Cookie": sessionCookie(token, expiresAt) } });
}
