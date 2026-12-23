import type { publicUser } from "@/lib/users";

export type PublicUser = ReturnType<typeof publicUser>;

/** fetch for our own JSON API. Throws an Error with the server's readable message. */
export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    ...(body !== undefined && { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(readableError(json));
  return json as T;
}

type ErrorBody = { error?: { message?: string; issues?: { path: string; message: string }[] } } | null;

export function readableError(json: unknown): string {
  const error = (json as ErrorBody)?.error;
  const issue = error?.issues?.[0];
  return issue ? `${issue.path}: ${issue.message}` : (error?.message ?? "Something went wrong. Please try again.");
}

export const errorText = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong. Please try again.");
export const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
