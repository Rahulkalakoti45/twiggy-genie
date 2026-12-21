import { createSession, hashPassword, sessionCookie } from "@/lib/auth";
import { query } from "@/lib/db";
import { apiError, parseBody } from "@/lib/http";
import { createUser, publicUser } from "@/lib/users";
import { signupSchema } from "@/lib/validation";

export async function POST(req: Request) {
  const { data, error } = await parseBody(req, signupSchema);
  if (error) return error;

  const existing = await query("SELECT 1 FROM users WHERE email = $1", [data.email]);
  if (existing.length) return apiError(409, "EMAIL_TAKEN", "An account with this email already exists");

  const user = await createUser({
    email: data.email,
    passwordHash: await hashPassword(data.password),
    name: data.name,
    diet: data.diet,
    allergens: data.allergens,
    city: data.city,
    address: data.address,
    defaultBudget: data.default_budget,
  });
  const { token, expiresAt } = await createSession(user.id);

  return Response.json(
    { user: publicUser(user), token },
    { status: 201, headers: { "Set-Cookie": sessionCookie(token, expiresAt) } },
  );
}
