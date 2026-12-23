// GET /api/restaurants?query=paneer&cuisine=North%20Indian&veg_only=true&max_price=300
//                      &min_rating=4&max_eta_minutes=30&min_spice=3&sort=eta&limit=5
import { searchRestaurants, searchSchema } from "@/lib/commerce/catalog";
import { CommerceError } from "@/lib/commerce/errors";
import { withUser } from "@/lib/http";

const NUMBER_PARAMS = ["max_price", "min_rating", "max_eta_minutes", "min_spice", "max_spice", "limit"];
const BOOLEAN_PARAMS = ["veg_only", "include_closed"];

/** Query strings are always text; convert to the types the shared schema expects. */
function fromQueryString(params: URLSearchParams) {
  const out: Record<string, unknown> = {};
  for (const [key, value] of params) {
    if (NUMBER_PARAMS.includes(key)) out[key] = Number(value);
    else if (BOOLEAN_PARAMS.includes(key)) out[key] = value === "true" || value === "1";
    else if (key === "exclude_allergens") out[key] = value.split(",").map((s) => s.trim()).filter(Boolean);
    else out[key] = value;
  }
  return out;
}

export const GET = withUser(async (user, req) => {
  const parsed = searchSchema.safeParse(fromQueryString(new URL(req.url).searchParams));
  if (!parsed.success) {
    throw new CommerceError("VALIDATION_ERROR", "Invalid search filters", 400, {
      issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  return searchRestaurants(user, parsed.data);
});
