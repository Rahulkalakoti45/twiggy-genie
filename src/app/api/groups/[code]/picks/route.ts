// PUT /api/groups/:code/picks {"dish_id","quantity"}: how many of this dish the caller wants. 0 removes it.
import { pickSchema, setPick } from "@/lib/commerce/groups";
import { groupRoute } from "@/lib/group-route";
import { bodyOf } from "@/lib/http";

export const PUT = groupRoute(async (code, key, req) => ({ group: await setPick(code, key, await bodyOf(req, pickSchema)) }));
