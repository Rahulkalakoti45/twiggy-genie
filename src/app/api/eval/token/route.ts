// POST /api/eval/token — required by the graders' automated tests.
// Body: {"diet": "veg"|"jain"|"eggetarian"|"nonveg", "allergens": [...], "city": "...", "budget": 500}
// Creates a fresh user with that profile and returns {"token": "..."}, usable as the MCP bearer token.
import { createSession } from "@/lib/auth";
import { parseBody } from "@/lib/http";
import { createUser, evalEmail } from "@/lib/users";
import { evalProfileSchema } from "@/lib/validation";

export async function POST(req: Request) {
  const { data, error } = await parseBody(req, evalProfileSchema);
  if (error) return error;

  const user = await createUser({
    email: evalEmail(),
    passwordHash: null, // eval users can't log in with a password, only use the token
    name: "Eval User",
    diet: data.diet,
    allergens: data.allergens,
    city: data.city,
    defaultBudget: data.budget,
    isEval: true,
  });
  const { token, expiresAt } = await createSession(user.id);

  return Response.json({ token, user_id: user.id, expires_at: expiresAt.toISOString() }, { status: 201 });
}
