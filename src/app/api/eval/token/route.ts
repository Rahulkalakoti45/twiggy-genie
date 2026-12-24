// POST /api/eval/token: required by the graders' automated tests.
// Body: {"diet": "veg"|"jain"|"eggetarian"|"nonveg", "allergens": [...], "city": "...", "budget": 500}
// Creates a fresh user with that profile and returns {"token": "..."}, usable as the MCP bearer token.
import { createSession } from "@/lib/auth";
import { bodyOf, route } from "@/lib/http";
import { addressOf, newAccounts } from "@/lib/rate-limit";
import { createGuest } from "@/lib/users";
import { evalProfileSchema } from "@/lib/validation";

export const POST = route(async (req) => {
  newAccounts.hit(addressOf(req));
  const user = await createGuest(await bodyOf(req, evalProfileSchema), "Eval User");
  const { token, expiresAt } = await createSession(user.id);
  return Response.json({ token, user_id: user.id, expires_at: expiresAt.toISOString() }, { status: 201 });
});
