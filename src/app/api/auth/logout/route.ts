// POST /api/auth/logout: deletes the session, so its token stops working, and clears the cookie.
import { clearSessionCookie, deleteSession, tokenFromRequest } from "@/lib/auth";
import { route } from "@/lib/http";

export const POST = route(async (req) => {
  const token = tokenFromRequest(req);
  if (token) await deleteSession(token);
  return Response.json({ ok: true }, { headers: { "Set-Cookie": clearSessionCookie() } });
});
