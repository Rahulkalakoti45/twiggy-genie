// Every business-rule failure is a CommerceError with a stable machine-readable code.
// REST routes turn it into {"error": {code, message, ...details}}; MCP tools return it
// as a structured tool error, so the agent (and graders) can see *why* something failed.
export class CommerceError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 400,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "CommerceError";
  }
}

/** The error to show the caller, or null if it is our own fault and must stay in the log. */
export function callerError(err: unknown): CommerceError | null {
  if (err instanceof CommerceError) return err;
  // Postgres can't store some characters, such as U+0000. That is bad input, not a crash.
  const code = (err as { code?: string } | null)?.code;
  return code === "22021" || code === "22P05" ? new CommerceError("INVALID_TEXT", "The text contains a character that isn't allowed", 400) : null;
}
