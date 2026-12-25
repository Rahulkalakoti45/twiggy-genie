// GET /api/groups/:code: what everybody with the link may see. No login: the code is the key.
import { getUser } from "@/lib/auth";
import { readGroup } from "@/lib/commerce/groups";
import { groupRoute } from "@/lib/group-route";

export const GET = groupRoute(async (code, key, req) => {
  const { host_id, ...seen } = await readGroup(code, key);
  return { ...seen, is_host: (await getUser(req))?.id === host_id };
});
