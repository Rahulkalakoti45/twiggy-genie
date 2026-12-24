// POST /api/auth/login {"email","password"}: sets the session cookie and returns the same token.
import { createSession, sessionCookie, verifyPassword } from "@/lib/auth";
import { CommerceError } from "@/lib/commerce/errors";
import { bodyOf, route } from "@/lib/http";
import { addressOf, wrongPasswords } from "@/lib/rate-limit";
import { findByEmail, publicUser } from "@/lib/users";
import { loginSchema } from "@/lib/validation";

export const POST = route(async (req) => {
  const { email, password } = await bodyOf(req, loginSchema);
  const key = `${addressOf(req)} ${email}`;
  wrongPasswords.check(key);
  const user = await findByEmail(email);
  // Same message whether the email or the password is wrong, so it doesn't reveal which emails exist.
  if (!user?.password_hash || !(await verifyPassword(password, user.password_hash))) {
    wrongPasswords.count(key);
    throw new CommerceError("INVALID_CREDENTIALS", "Wrong email or password", 401);
  }
  wrongPasswords.forget(key);
  const { token, expiresAt } = await createSession(user.id);
  return Response.json({ user: publicUser(user), token }, { headers: { "Set-Cookie": sessionCookie(token, expiresAt) } });
});
