// Which LLM answers, and what happens when it can't. Free tiers run out and models
// hang, so Genie walks a list: the first model that starts answering wins.
//   GENIE_MODELS="google:gemini-3.5-flash-lite,groq:openai/gpt-oss-120b"
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import type { LanguageModelV4 } from "@ai-sdk/provider";

const DEFAULT_MODELS = "google:gemini-3.5-flash-lite,google:gemini-3.1-flash-lite,groq:openai/gpt-oss-120b";
const START_TIMEOUT_MS = 10_000;
const MAX_WAIT_MS = 20_000;

export class NoModelError extends Error {}

/** Models from GENIE_MODELS whose provider has an API key set. */
export function configuredModels(env = process.env): LanguageModelV4[] {
  return (env.GENIE_MODELS || DEFAULT_MODELS).split(",").flatMap((entry): LanguageModelV4[] => {
    const [provider, ...rest] = entry.trim().split(":");
    const id = rest.join(":");
    if (provider === "google" && env.GEMINI_API_KEY) return [createGoogleGenerativeAI({ apiKey: env.GEMINI_API_KEY })(id)];
    if (provider === "groq" && env.GROQ_API_KEY) return [createGroq({ apiKey: env.GROQ_API_KEY })(id)];
    return [];
  });
}

/**
 * One model made of many. Falls through on any error or if a model doesn't start within
 * the timeout. If every model failed and one was only rate-limited, wait and go round once
 * more: free limits are per minute, so a short wait beats an apology. Switching happens only before
 * the first token: once text has reached the user we don't restart the sentence with another model.
 */
export function withFallback(models: LanguageModelV4[], onUse: (id: string) => void = () => {}, timeoutMs = START_TIMEOUT_MS): LanguageModelV4 {
  if (!models.length) throw new NoModelError("No LLM configured: set GEMINI_API_KEY or GROQ_API_KEY");

  async function attempt<T>(callerSignal: AbortSignal | undefined, call: (m: LanguageModelV4, signal: AbortSignal) => PromiseLike<T>): Promise<T> {
    let lastError: unknown;
    let wait: number | null = null;
    for (const m of [...models, null, ...models]) {
      if (m === null) { // end of the first round
        if (wait === null) break;
        console.warn(`Genie: every model failed, retrying in ${wait}ms`);
        await new Promise((r) => setTimeout(r, wait!));
        continue;
      }
      if (callerSignal?.aborted) throw callerSignal.reason;
      const timeout = new AbortController();
      const timer = setTimeout(() => timeout.abort(new Error(`${m.modelId} did not answer in ${timeoutMs}ms`)), timeoutMs);
      try {
        const result = await call(m, callerSignal ? AbortSignal.any([callerSignal, timeout.signal]) : timeout.signal);
        onUse(m.modelId);
        return result;
      } catch (err) {
        if (callerSignal?.aborted) throw err; // the user left; don't try the next model
        lastError = err;
        const retryAfter = rateLimitWait(err);
        if (retryAfter !== null) wait = Math.min(wait ?? MAX_WAIT_MS, retryAfter);
        console.warn(`Genie: ${m.modelId} failed, trying next.`, err instanceof Error ? err.message.slice(0, 200) : err);
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastError;
  }

  return {
    specificationVersion: "v4",
    provider: "genie-fallback",
    modelId: models.map((m) => m.modelId).join(" → "),
    supportedUrls: {},
    doGenerate: (o) => attempt(o.abortSignal, (m, abortSignal) => m.doGenerate({ ...o, abortSignal })),
    doStream: (o) => attempt(o.abortSignal, async (m, abortSignal) => {
      const result = await m.doStream({ ...o, abortSignal });
      return { ...result, stream: await startedStream(result.stream) };
    }),
  };
}

/** Milliseconds to wait if this is a rate-limit error, else null. */
export function rateLimitWait(err: unknown): number | null {
  const { message = "", statusCode } = (err ?? {}) as { message?: string; statusCode?: number };
  if (statusCode !== 429 && !/\b429\b|quota|rate limit/i.test(message)) return null;
  const said = message.match(/(?:retry|try again) in ([\d.]+)\s*(ms|s)/i);
  if (!said) return 8_000;
  return Math.min(Math.ceil(Number(said[1]) * (said[2].toLowerCase() === "ms" ? 1 : 1000)) + 1000, MAX_WAIT_MS);
}

type Stream = Awaited<ReturnType<LanguageModelV4["doStream"]>>["stream"];

/** Wait for real output, so an error or hang at the start can still use the next model. */
async function startedStream(stream: Stream): Promise<Stream> {
  const reader = stream.getReader();
  const head: Awaited<ReturnType<typeof reader.read>>["value"][] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value.type === "error") throw value.error;
    head.push(value);
    if (value.type !== "stream-start" && value.type !== "response-metadata" && value.type !== "raw") break;
  }
  return new ReadableStream({
    async pull(controller) {
      if (head.length) return controller.enqueue(head.shift()!);
      const { done, value } = await reader.read();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    cancel: (reason) => reader.cancel(reason),
  });
}
