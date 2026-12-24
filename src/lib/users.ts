import { randomUUID } from "node:crypto";
import { query } from "./db";
import { CITIES, type City } from "./cities";
import { USER_COLUMNS, type User } from "./auth";
import type { z } from "zod";
import { CommerceError } from "./commerce/errors";
import type { Diet, evalProfileSchema, profileUpdateSchema } from "./validation";

export type NewUser = {
  email: string;
  passwordHash: string | null;
  name: string;
  diet: Diet;
  allergens: string[];
  city: City;
  address?: string;
  defaultBudget: number;
  isEval?: boolean;
};

/** Creates a user. Delivery coordinates default to the city centre (no geocoding API needed). */
export async function createUser(u: NewUser): Promise<User> {
  const loc = CITIES[u.city];
  const rows = await query<User>(
    `INSERT INTO users (email, password_hash, name, diet, allergens, city, address, lat, lng, default_budget, is_eval)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING ${USER_COLUMNS}`,
    [
      u.email,
      u.passwordHash,
      u.name,
      u.diet,
      u.allergens,
      u.city,
      u.address || loc.address,
      loc.lat,
      loc.lng,
      u.defaultBudget,
      u.isEval ?? false,
    ],
  ).catch((err) => {
    // The database decides, so two sign-ups at the same moment can't both win.
    if (err?.code === "23505") throw new CommerceError("EMAIL_TAKEN", "An account with this email already exists", 409);
    throw err;
  });
  return rows[0];
}

/** A user without a password, for the graders' tests and for "try it without an account". */
export const createGuest = (profile: z.infer<typeof evalProfileSchema>, name: string) =>
  createUser({
    email: `eval+${randomUUID()}@eval.twiggy.local`,
    passwordHash: null,
    name,
    diet: profile.diet,
    allergens: profile.allergens,
    city: profile.city,
    defaultBudget: profile.budget,
    isEval: true,
  });

export async function findByEmail(email: string): Promise<(User & { password_hash: string | null }) | null> {
  const rows = await query<User & { password_hash: string | null }>(`SELECT ${USER_COLUMNS}, password_hash FROM users WHERE email = $1`, [email]);
  return rows[0] ?? null;
}

/** Changes only the fields that were sent. A new city moves the delivery point to that city's centre. */
export async function updateUser(id: string, changes: z.infer<typeof profileUpdateSchema>): Promise<User> {
  const loc = changes.city ? CITIES[changes.city] : null;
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
      id,
      changes.name ?? null,
      changes.diet ?? null,
      changes.allergens ?? null, // allergensSchema already removed repeats
      changes.city ?? null,
      changes.address || (loc?.address ?? null),
      loc?.lat ?? null,
      loc?.lng ?? null,
      changes.default_budget ?? null,
    ],
  );
  return rows[0];
}

/** Deletes the user. The database removes their sessions, cart, orders and chats with them (ON DELETE CASCADE). */
export async function deleteUser(user: User): Promise<void> {
  // The README's logins are public, so one visitor could delete them for everybody else.
  if (user.email.endsWith("@twiggy.example")) {
    throw new CommerceError("SHARED_ACCOUNT", "This is a shared test account, so it can't be deleted", 403);
  }
  await query("DELETE FROM users WHERE id = $1", [user.id]);
}

/** Public view of a user: never includes the password hash. */
export function publicUser(u: User) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    diet: u.diet,
    allergens: u.allergens,
    city: u.city,
    address: u.address,
    default_budget: u.default_budget,
  };
}
