import { ZodError, type ZodType } from "zod";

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
