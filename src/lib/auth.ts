import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { query } from "./db";
import type { Diet } from "./validation";

export const SESSION_COOKIE = "tg_session";
const SESSION_DAYS = 30;

export type User = {
  id: string;
  email: string;
  name: string;
  diet: Diet;
  allergens: string[];
  city: string;
  address: string;
  lat: number;
  lng: number;
  default_budget: number;
  is_eval: boolean;
};

export const USER_COLUMNS =
  "id, email, name, diet, allergens, city, address, lat, lng, default_budget, is_eval";

// ---------- passwords ----------

export const hashPassword = (password: string) => bcrypt.hash(password, 10);
export const verifyPassword = (password: string, hash: string) => bcrypt.compare(password, hash);

// ---------- session tokens ----------
// A token is 32 random bytes. We give the raw token to the client once and store
// only its SHA-256 hash, so a database leak doesn't leak usable tokens.

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export async function createSession(userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = "tg_" + randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await query("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)", [
    sha256(token),
    userId,
    expiresAt,
  ]);
  return { token, expiresAt };
}

export async function deleteSession(token: string): Promise<void> {
  await query("DELETE FROM sessions WHERE token_hash = $1", [sha256(token)]);
}

export async function userFromToken(token: string): Promise<User | null> {
  if (!token.startsWith("tg_")) return null;
  const rows = await query<User>(
    `SELECT u.id, u.email, u.name, u.diet, u.allergens, u.city, u.address,
            u.lat, u.lng, u.default_budget, u.is_eval
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [sha256(token)],
  );
  return rows[0] ?? null;
}

/** Reads the token from "Authorization: Bearer …" (MCP, scripts) or the session cookie (web app). */
export function tokenFromRequest(req: Request): string | null {
  const header = req.headers.get("authorization");
  if (header?.toLowerCase().startsWith("bearer ")) return header.slice(7).trim();
  const cookie = req.headers.get("cookie") ?? "";
  const match = cookie.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`));
  return match ? decodeURIComponent(match[1]) : null;
}

/** The single place that decides who the caller is. user_id never comes from the request body. */
export async function getUser(req: Request): Promise<User | null> {
  const token = tokenFromRequest(req);
  return token ? userFromToken(token) : null;
}

export function sessionCookie(token: string, expiresAt: Date): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Expires=${expiresAt.toUTCString()}${secure}`;
}

export const clearSessionCookie = () =>
  `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Expires=Thu, 01 Jan 1970 00:00:00 GMT`;
