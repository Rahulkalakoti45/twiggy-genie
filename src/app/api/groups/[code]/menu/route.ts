// GET /api/groups/:code/menu: dishes that are safe for everybody in the group.
import { groupMenu } from "@/lib/commerce/groups";
import { groupRoute } from "@/lib/group-route";

export const GET = groupRoute((code, key) => groupMenu(code, key));
