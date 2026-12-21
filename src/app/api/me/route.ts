// GET /api/me  — the logged-in user's profile
// PATCH /api/me — update profile (diet, allergens, address, city, default budget, name)
import { getUser, USER_COLUMNS, type User } from "@/lib/auth";
import { CITIES } from "@/lib/cities";
import { query } from "@/lib/db";
import { parseBody, unauthorized } from "@/lib/http";
import { publicUser } from "@/lib/users";
import { profileUpdateSchema } from "@/lib/validation";

export async function GET(req: Request) {
  const user = await getUser(req);
  if (!user) return unauthorized();
  return Response.json({ user: publicUser(user) });
}

export async function PATCH(req: Request) {
  const user = await getUser(req);
  if (!user) return unauthorized();
  const { data, error } = await parseBody(req, profileUpdateSchema);
  if (error) return error;

  // Changing city moves the delivery point to that city's centre.
  const loc = data.city ? CITIES[data.city] : null;
  const rows = await query<User>(
    `UPDATE users SET
       name           = COALESCE($2, name),
       diet           = COALESCE($3, diet),
       allergens      = COALESCE($4, allergens),
       city           = COALESCE($5, city),
       address        = COALESCE($6, address),
       lat            = COALESCE($7, lat),
       lng            = COALESCE($8, lng),
       default_budget = COALESCE($9, default_budget)
     WHERE id = $1
     RETURNING ${USER_COLUMNS}`,
    [
      user.id,
      data.name ?? null,
      data.diet ?? null,
      data.allergens ? [...new Set(data.allergens)] : null,
      data.city ?? null,
      data.address || (loc ? loc.address : null),
      loc?.lat ?? null,
      loc?.lng ?? null,
      data.default_budget ?? null,
    ],
  );
  return Response.json({ user: publicUser(rows[0]) });
}
