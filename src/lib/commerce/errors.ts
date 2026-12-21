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
