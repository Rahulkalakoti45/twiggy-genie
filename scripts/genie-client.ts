// A small HTTP client for Genie, shared by `npm run chat` and `npm run eval`.
// It uses only the public API, so it works the same on localhost and on the live link.
import { DefaultChatTransport, readUIMessageStream, type UIMessageChunk } from "ai";
import type { GenieMessage } from "../src/lib/genie/gate";

export const BASE = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");

class Transport extends DefaultChatTransport<GenieMessage> {
  parse(body: ReadableStream<Uint8Array<ArrayBuffer>>): ReadableStream<UIMessageChunk> {
    return this.processResponseStream(body);
  }
}

/** A fresh user with this profile, exactly like the graders create one. */
export async function evalToken(profile: unknown): Promise<string> {
  const res = await fetch(`${BASE}/api/eval/token`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(profile),
  });
  if (!res.ok) throw new Error(`eval token: ${res.status} ${await res.text()}`);
  return (await res.json()).token;
}

export async function getJson<T>(token: string, path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { headers: { authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return res.json();
}

/** Send one message and wait for Genie's whole reply. */
export async function chat(token: string, conversation_id: string | null, message: string) {
  const res = await fetch(`${BASE}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ conversation_id, message }),
  });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  let reply: GenieMessage | undefined;
  for await (const m of readUIMessageStream<GenieMessage>({ stream: new Transport().parse(res.body!) as never })) reply = m;
  return { conversation_id: res.headers.get("x-conversation-id"), reply };
}
