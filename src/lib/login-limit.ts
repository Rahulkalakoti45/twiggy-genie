// Slows down password guessing: 10 wrong passwords for one email from one address, then a 15-minute wait.
// Kept in memory, so each server instance counts for itself and a restart forgets. That is enough to make
// guessing slow without a database write on every wrong password.
import { CommerceError } from "./commerce/errors";

const MAX_WRONG = 10;
const WAIT_MS = 15 * 60 * 1000;

const wrong = new Map<string, { count: number; until: number }>();

/** One key per email and address, so a stranger can't lock the real owner out. Vercel sets x-forwarded-for itself. */
export const loginKey = (req: Request, email: string) =>
  `${req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local"} ${email}`;

export function assertMayTry(key: string, now = Date.now()) {
  const entry = wrong.get(key);
  if (!entry || entry.until <= now || entry.count < MAX_WRONG) return;
  const minutes = Math.ceil((entry.until - now) / 60_000);
  throw new CommerceError("TOO_MANY_ATTEMPTS", `Too many wrong passwords. Try again in ${minutes} min.`, 429);
}

export function countWrong(key: string, now = Date.now()) {
  if (wrong.size > 5000) for (const [k, e] of wrong) if (e.until <= now) wrong.delete(k);
  const entry = wrong.get(key);
  wrong.set(key, { count: entry && entry.until > now ? entry.count + 1 : 1, until: now + WAIT_MS });
}

export const forgetWrong = (key: string) => wrong.delete(key);
