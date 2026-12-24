// POST /api/auth/login {"email","password"}: sets the session cookie and returns the same token.
import { createSession, sessionCookie, verifyPassword } from "@/lib/auth";
import { CommerceError } from "@/lib/commerce/errors";
import { bodyOf, route } from "@/lib/http";
import { assertMayTry, countWrong, forgetWrong, loginKey } from "@/lib/login-limit";
import { findByEmail, publicUser } from "@/lib/users";
import { loginSchema } from "@/lib/validation";

export const POST = route(async (req) => {
  const { email, password } = await bodyOf(req, loginSchema);
  const key = loginKey(req, email);
  assertMayTry(key);
  const user = await findByEmail(email);
  // Same message whether the email or the password is wrong, so it doesn't reveal which emails exist.
  if (!user?.password_hash || !(await verifyPassword(password, user.password_hash))) {
    countWrong(key);
    throw new CommerceError("INVALID_CREDENTIALS", "Wrong email or password", 401);
  }
  forgetWrong(key);
  const { token, expiresAt } = await createSession(user.id);
  return Response.json({ user: publicUser(user), token }, { headers: { "Set-Cookie": sessionCookie(token, expiresAt) } });
});
