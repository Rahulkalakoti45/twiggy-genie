// POST /api/groups/:code/join {"name","diet","allergens"}: a friend joins, without an account.
import { joinGroup, joinSchema, readGroup, seatCookie } from "@/lib/commerce/groups";
import { groupRoute } from "@/lib/group-route";
import { bodyOf } from "@/lib/http";

export const POST = groupRoute(async (code, key, req) => {
  const already = await readGroup(code, key);
  if (already.you) return { group: already.group, you: already.you };
  const mine = await joinGroup(code, await bodyOf(req, joinSchema));
  const { group, you } = await readGroup(code, mine);
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return Response.json({ group, you }, {
    status: 201,
    headers: { "Set-Cookie": `${seatCookie(code)}=${mine}; Path=/api/groups/${code}; HttpOnly; SameSite=Lax; Max-Age=172800${secure}` },
  });
});
