import { createSession, sessionCookie, USER_COLUMNS, verifyPassword, type User } from "@/lib/auth";
import { query } from "@/lib/db";
import { apiError, parseBody } from "@/lib/http";
import { publicUser } from "@/lib/users";
import { loginSchema } from "@/lib/validation";

export async function POST(req: Request) {
  const { data, error } = await parseBody(req, loginSchema);
  if (error) return error;

  const rows = await query<User & { password_hash: string | null }>(
    `SELECT ${USER_COLUMNS}, password_hash FROM users WHERE email = $1`,
    [data.email],
  );
  const user = rows[0];
  // Same message whether the email or the password is wrong, so attackers can't probe which emails exist.
  if (!user?.password_hash || !(await verifyPassword(data.password, user.password_hash))) {
    return apiError(401, "INVALID_CREDENTIALS", "Wrong email or password");
  }

  const { token, expiresAt } = await createSession(user.id);
  return Response.json(
    { user: publicUser(user), token },
    { headers: { "Set-Cookie": sessionCookie(token, expiresAt) } },
  );
}
