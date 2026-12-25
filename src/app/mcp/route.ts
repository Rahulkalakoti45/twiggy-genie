// /mcp: the Twiggy MCP server over Streamable HTTP.
// Auth: "Authorization: Bearer <token>" (from login or POST /api/eval/token).
//
// Stateless mode: every HTTP request builds a fresh server bound to the caller's user
// and answers with plain JSON (no long-lived SSE stream). That fits serverless hosting:
// no in-memory sessions to lose between requests, and per-user isolation is automatic
// because the user comes from the token, never from tool arguments.
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { connection } from "next/server";
import { getUser } from "@/lib/auth";
import { createTwiggyServer } from "@/lib/mcp/server";
import { apiCalls } from "@/lib/rate-limit";

/** Browser-based MCP clients need CORS. "*" is safe: it never lets another site send our cookie. */
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-ID",
  "Access-Control-Max-Age": "86400",
};

const refuse = (status: number, code: number, message: string, headers = {}) =>
  Response.json({ jsonrpc: "2.0", error: { code, message }, id: null }, { status, headers: { ...CORS, ...headers } });

const unauthorized = () =>
  refuse(401, -32001, "Unauthorized: send 'Authorization: Bearer <token>'. Get a test token with POST /api/eval/token.", {
    "WWW-Authenticate": 'Bearer realm="twiggy", error="invalid_token"',
  });

export async function POST(req: Request): Promise<Response> {
  await connection(); // per-user, never prerendered or cached
  const user = await getUser(req);
  if (!user) return unauthorized();
  try {
    apiCalls.hit(user.id);
  } catch (err) {
    return refuse(429, -32000, (err as Error).message);
  }

  const server = createTwiggyServer(user, new URL(req.url).origin);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // stateless
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    const res = await transport.handleRequest(req);
    Object.entries(CORS).forEach(([name, value]) => res.headers.set(name, value));
    return res;
  } finally {
    // JSON mode has produced the full response by now, so it's safe to clean up.
    await transport.close();
    await server.close();
  }
}

export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });

// No server-initiated stream and no sessions to end. The MCP spec's answer to both is 405;
// an empty 200 stream would make clients reconnect again and again.
const notAllowed = () => new Response(null, { status: 405, headers: { ...CORS, Allow: "POST, OPTIONS" } });
export const GET = notAllowed;
export const DELETE = notAllowed;
