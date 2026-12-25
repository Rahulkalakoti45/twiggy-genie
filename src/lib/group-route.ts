import { CommerceError } from "./commerce/errors";
import { seatCookie } from "./commerce/groups";
import { route } from "./http";
import { addressOf, groupCalls } from "./rate-limit";

/** A route for people with a group link. `key` is the cookie that says which friend this is, or null. */
export const groupRoute = (handler: (code: string, key: string | null, req: Request) => Promise<unknown>) =>
  route<{ params: Promise<{ code: string }> }>(async (req, { params }) => {
    const { code } = await params;
    if (!/^[\w-]{12}$/.test(code)) throw new CommerceError("GROUP_NOT_FOUND", "This link doesn't belong to a group order", 404);
    groupCalls.hit(addressOf(req));
    const cookies = (req.headers.get("cookie") ?? "").split(/;\s*/).map((c) => c.split("="));
    return handler(code, cookies.find(([name]) => name === seatCookie(code))?.[1] ?? null, req);
  });
