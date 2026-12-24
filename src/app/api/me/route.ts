// GET /api/me: the logged-in user's profile.
// PATCH /api/me: update it (diet, allergens, address, city, default budget, name).
// DELETE /api/me: delete the account and everything saved with it.
import { clearSessionCookie } from "@/lib/auth";
import { bodyOf, withUser } from "@/lib/http";
import { deleteUser, publicUser, updateUser } from "@/lib/users";
import { profileUpdateSchema } from "@/lib/validation";

export const GET = withUser(async (user) => ({ user: publicUser(user) }));

export const PATCH = withUser(async (user, req) => ({
  user: publicUser(await updateUser(user.id, await bodyOf(req, profileUpdateSchema))),
}));

export const DELETE = withUser(async (user) => {
  await deleteUser(user);
  return Response.json({ ok: true }, { headers: { "Set-Cookie": clearSessionCookie() } });
});
