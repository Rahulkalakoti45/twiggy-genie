import type { User } from "../auth";
import { query } from "../db";
import type { GenieMessage } from "./gate";

/** Messages of the user's own conversation, or null if it doesn't exist (or isn't theirs). */
export async function loadConversation(user: User, id: string): Promise<GenieMessage[] | null> {
  const rows = await query<{ messages: GenieMessage[] }>(
    "SELECT messages FROM conversations WHERE id = $1 AND user_id = $2",
    [id, user.id],
  );
  return rows[0]?.messages ?? null;
}

/** Shown when the user opens the page again. */
export async function latestConversation(user: User): Promise<{ id: string; messages: GenieMessage[] } | null> {
  const rows = await query<{ id: string; messages: GenieMessage[] }>(
    "SELECT id, messages FROM conversations WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 1",
    [user.id],
  );
  return rows[0] ?? null;
}

export async function createConversation(user: User): Promise<string> {
  const rows = await query<{ id: string }>("INSERT INTO conversations (user_id) VALUES ($1) RETURNING id", [user.id]);
  return rows[0].id;
}

export async function saveConversation(user: User, id: string, messages: GenieMessage[]): Promise<void> {
  await query("UPDATE conversations SET messages = $3, updated_at = now() WHERE id = $1 AND user_id = $2", [
    id, user.id, JSON.stringify(messages),
  ]);
}
