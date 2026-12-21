import { randomUUID } from "node:crypto";
import { query } from "./db";
import { CITIES, type City } from "./cities";
import { USER_COLUMNS, type User } from "./auth";
import type { Diet } from "./validation";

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
      [...new Set(u.allergens)],
      u.city,
      u.address || loc.address,
      loc.lat,
      loc.lng,
      u.defaultBudget,
      u.isEval ?? false,
    ],
  );
  return rows[0];
}

export const evalEmail = () => `eval+${randomUUID()}@eval.twiggy.local`;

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
