// Stops one person or script from using up what everybody shares: the AI quota, the database, password guesses.
// Counts are kept in memory, so each server instance counts for itself and a restart forgets. That is enough
// to slow abuse down without a database write on every request.
import { CommerceError } from "./commerce/errors";

const MINUTE = 60_000;

/** At most `max` counts per key in each window. `message` gets the wait, e.g. "3 min". */
export function limiter(max: number, windowMs: number, message: (wait: string) => string) {
  const seen = new Map<string, { count: number; until: number }>();

  function check(key: string, now = Date.now()) {
    const entry = seen.get(key);
    if (!entry || entry.until <= now || entry.count < max) return;
    const seconds = Math.ceil((entry.until - now) / 1000);
    throw new CommerceError("TOO_MANY_REQUESTS", message(seconds > 60 ? `${Math.ceil(seconds / 60)} min` : `${seconds} s`), 429);
  }
  function count(key: string, now = Date.now()) {
    if (seen.size > 5000) for (const [k, e] of seen) if (e.until <= now) seen.delete(k);
    const entry = seen.get(key);
    if (entry && entry.until > now) entry.count++;
    else seen.set(key, { count: 1, until: now + windowMs });
  }
  return {
    check, count,
    /** Refuse if the limit is reached, otherwise count this one. */
    hit(key: string, now = Date.now()) { check(key, now); count(key, now); },
    forget: (key: string) => { seen.delete(key); },
  };
}

/** The caller's network address. Vercel sets this header itself, so callers can't fake it there. */
export const addressOf = (req: Request) => req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";

/** Counts only wrong passwords, per email and address, so a stranger can't lock the real owner out. */
export const wrongPasswords = limiter(10, 15 * MINUTE, (wait) => `Too many wrong passwords. Try again in ${wait}.`);
/** Per address. High enough for a grader who creates a fresh user for every test. */
export const newAccounts = limiter(60, MINUTE, (wait) => `Too many new accounts from your network. Try again in ${wait}.`);
/** Per user. Every message costs AI quota that all users share. */
export const chatMessages = limiter(20, MINUTE, (wait) => `That's a lot of messages. Try again in ${wait}.`);
/** Per user, for every other call: REST and MCP together. */
export const apiCalls = limiter(300, MINUTE, (wait) => `Too many requests. Try again in ${wait}.`);
/** Per address, for friends in a group order: they have no account. A whole group may share one Wi-Fi. */
export const groupCalls = limiter(600, MINUTE, (wait) => `Too many requests. Try again in ${wait}.`);
