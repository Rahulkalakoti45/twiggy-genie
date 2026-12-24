// POST /api/auth/signup {"email","password","name","city", …}: create an account and log in.
import { createSession, hashPassword, sessionCookie } from "@/lib/auth";
import { bodyOf, route } from "@/lib/http";
import { addressOf, newAccounts } from "@/lib/rate-limit";
import { createUser, publicUser } from "@/lib/users";
import { signupSchema } from "@/lib/validation";

export const POST = route(async (req) => {
  newAccounts.hit(addressOf(req));
  const { password, default_budget, ...profile } = await bodyOf(req, signupSchema);
  const user = await createUser({ ...profile, passwordHash: await hashPassword(password), defaultBudget: default_budget });
  const { token, expiresAt } = await createSession(user.id);
  return Response.json({ user: publicUser(user), token }, { status: 201, headers: { "Set-Cookie": sessionCookie(token, expiresAt) } });
});
