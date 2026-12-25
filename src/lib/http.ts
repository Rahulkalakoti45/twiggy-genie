import { connection } from "next/server";
import type { ZodType } from "zod";
import { getUser, type User } from "./auth";
import { callerError, CommerceError } from "./commerce/errors";
import { apiCalls } from "./rate-limit";

/** Consistent error shape for every API route: { error: { code, message } }. */
function apiError(status: number, code: string, message: string, extra?: Record<string, unknown>) {
  return Response.json({ error: { code, message, ...extra } }, { status });
}

const unauthorized = () =>
  apiError(401, "UNAUTHORIZED", "Missing or invalid token. Send 'Authorization: Bearer <token>'.");

/**
 * Wraps every API route: runs the handler, sends its result as JSON, and turns CommerceErrors into
 * clean JSON errors. Unexpected errors become a 500 without leaking internals.
 */
export function route<C>(handler: (req: Request, ctx: C) => Promise<unknown>) {
  return async (req: Request, ctx: C): Promise<Response> => {
    // API answers must never be prerendered or cached at build time. This must run outside
    // the try/catch so Next.js's internal "bail out" signal isn't swallowed.
    await connection();
    try {
      const result = await handler(req, ctx);
      return result instanceof Response ? result : Response.json(result);
    } catch (err) {
      const known = callerError(err);
      if (known) return apiError(known.status, known.code, known.message, known.details);
      console.error(err);
      return apiError(500, "INTERNAL_ERROR", "Something went wrong");
    }
  };
}

/** A route for logged-in users only: the user comes from the token, never from the request body. */
export const withUser = <C>(handler: (user: User, req: Request, ctx: C) => Promise<unknown>) =>
  route<C>(async (req, ctx) => {
    const user = await getUser(req);
    if (!user) return unauthorized();
    apiCalls.hit(user.id);
    return handler(user, req, ctx);
  });

/** Check a value against a schema. Throws a 400 that says which fields are wrong. */
export function validate<T>(schema: ZodType<T>, value: unknown, message = "Invalid input"): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  throw new CommerceError("VALIDATION_ERROR", message, 400, {
    issues: result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
  });
}

/** Parse and check a JSON body. */
export async function bodyOf<T>(req: Request, schema: ZodType<T>): Promise<T> {
  const json = await req.json().catch(() => {
    throw new CommerceError("INVALID_JSON", "Request body must be valid JSON", 400);
  });
  return validate(schema, json);
}
