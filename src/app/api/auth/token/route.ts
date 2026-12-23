// POST /api/auth/token: a new bearer token for the logged-in user, to connect Claude, Cursor
// or any MCP client. Shown once; only its hash is stored.
import { createSession } from "@/lib/auth";
import { withUser } from "@/lib/http";

export const POST = withUser(async (user, req) => {
  const { token, expiresAt } = await createSession(user.id);
  return { token, expires_at: expiresAt.toISOString(), mcp_url: new URL("/mcp", req.url).href };
});
