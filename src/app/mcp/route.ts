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

function unauthorized() {
  return Response.json(
    {
      jsonrpc: "2.0",
      error: { code: -32001, message: "Unauthorized: send 'Authorization: Bearer <token>'. Get a test token with POST /api/eval/token." },
      id: null,
    },
    { status: 401, headers: { "WWW-Authenticate": 'Bearer realm="twiggy", error="invalid_token"' } },
  );
}

async function handle(req: Request): Promise<Response> {
  await connection(); // per-user, never prerendered or cached
  const user = await getUser(req);
  if (!user) return unauthorized();

  const server = createTwiggyServer(user);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // stateless
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    return await transport.handleRequest(req);
  } finally {
    // JSON mode has produced the full response by now, so it's safe to clean up.
    await transport.close();
    await server.close();
  }
}

export const POST = handle;
export const GET = handle; // stateless server: the transport answers 405 (no server-initiated stream)
export const DELETE = handle;
