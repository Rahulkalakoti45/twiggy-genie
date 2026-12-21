import { connection } from "next/server";
import { ZodError, type ZodType } from "zod";
import { getUser, type User } from "./auth";
import { CommerceError } from "./commerce/errors";

/** Consistent error shape for every API route: { error: { code, message } }. */
export function apiError(status: number, code: string, message: string, extra?: Record<string, unknown>) {
  return Response.json({ error: { code, message, ...extra } }, { status });
}

export const unauthorized = () =>
  apiError(401, "UNAUTHORIZED", "Missing or invalid token. Send 'Authorization: Bearer <token>'.");

/** Parse and validate a JSON body. Returns either the data or a ready-made 400 response. */
export async function parseBody<T>(
  req: Request,
  schema: ZodType<T>,
): Promise<{ data: T; error?: never } | { data?: never; error: Response }> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return { error: apiError(400, "INVALID_JSON", "Request body must be valid JSON") };
  }
  const result = schema.safeParse(json);
  if (!result.success) return { error: validationError(result.error) };
  return { data: result.data };
}

export function validationError(err: ZodError) {
  return apiError(400, "VALIDATION_ERROR", "Invalid input", {
    issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
  });
}

/**
 * Wraps an authenticated route: resolves the user from the token, runs the handler,
 * and turns CommerceErrors into clean JSON errors. Unexpected errors become a 500
 * without leaking internals.
 */
export function withUser<C>(handler: (user: User, req: Request, ctx: C) => Promise<unknown>) {
  return async (req: Request, ctx: C): Promise<Response> => {
    // Per-user data must never be prerendered or cached at build time. This must run
    // outside the try/catch so Next.js's internal "bail out" signal isn't swallowed.
    await connection();
    try {
      const user = await getUser(req);
      if (!user) return unauthorized();
      const result = await handler(user, req, ctx);
      return result instanceof Response ? result : Response.json(result);
    } catch (err) {
      if (err instanceof CommerceError) return apiError(err.status, err.code, err.message, err.details);
      console.error(err);
      return apiError(500, "INTERNAL_ERROR", "Something went wrong");
    }
  };
}

/** Parse a JSON body against a schema, throwing a CommerceError (for use inside withUser). */
export async function bodyOf<T>(req: Request, schema: ZodType<T>): Promise<T> {
  const json = await req.json().catch(() => {
    throw new CommerceError("INVALID_JSON", "Request body must be valid JSON", 400);
  });
  const result = schema.safeParse(json);
  if (!result.success) {
    throw new CommerceError("VALIDATION_ERROR", "Invalid input", 400, {
      issues: result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  return result.data;
}
