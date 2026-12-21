import { clearSessionCookie, deleteSession, tokenFromRequest } from "@/lib/auth";

export async function POST(req: Request) {
  const token = tokenFromRequest(req);
  if (token) await deleteSession(token);
  return Response.json({ ok: true }, { headers: { "Set-Cookie": clearSessionCookie() } });
}
