// Which LLM answers, and what happens when it can't. Free tiers run out and models
// hang, so Genie walks a list: the first model that starts answering wins.
//   GENIE_MODELS="google:gemini-3.5-flash-lite,groq:openai/gpt-oss-120b"
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import type { LanguageModelV4 } from "@ai-sdk/provider";

/**
 * Best first, then the other company: when one Google model hangs, the other one often does too. Each has its own free limit,
 * so every extra one keeps Genie answering a little longer. All were tested with real orders.
 */
const DEFAULT_MODELS = "google:gemini-3.5-flash-lite,groq:openai/gpt-oss-120b,google:gemini-3.1-flash-lite,groq:openai/gpt-oss-20b,groq:qwen/qwen3.8-27b";
const SLOW_MS = 2_500; // they normally start within a second
const START_TIMEOUT_MS = 12_000;
const REST_MS = 60_000;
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

/** Models that were just slow or rate-limited, and until when. They go to the back of the line, but are never dropped. */
type Resting = Map<string, number>;
const resting: Resting = new Map();

/**
 * One model made of many: the first one that starts answering wins.
 * - A model that fails is followed by the next one at once.
 * - A model that is silent for `slowMs` keeps its chance, but the next one starts next to it. After that, half as long is enough.
 * - If all failed and one was only rate-limited, wait and go round once more: free limits are per minute, so a short wait beats an apology.
 * Switching happens only before the first token: once text has reached the user we don't restart the sentence with another model.
 */
export function withFallback(
  models: LanguageModelV4[], onUse: (id: string) => void = () => {},
  { slowMs = SLOW_MS, timeoutMs = START_TIMEOUT_MS, rest = resting }: { slowMs?: number; timeoutMs?: number; rest?: Resting } = {},
): LanguageModelV4 {
  if (!models.length) throw new NoModelError("No LLM configured: set GEMINI_API_KEY or GROQ_API_KEY");
  type Call<T> = (m: LanguageModelV4, signal: AbortSignal) => PromiseLike<T>;

  function round<T>(call: Call<T>, caller?: AbortSignal): Promise<T> {
    const isResting = (m: LanguageModelV4) => Number((rest.get(m.modelId) ?? 0) > Date.now());
    const line = [...models].sort((a, b) => isResting(a) - isResting(b)); // a stable sort, so the best stay first
    const restNow = (m: LanguageModelV4) => rest.set(m.modelId, Date.now() + REST_MS);
    const running = new Set<AbortController>();
    let next = 0, wait: number | null = null, over = false;

    return new Promise((resolve, reject) => {
      function start() {
        const m = line[next++];
        if (over || !m) return;
        const own = new AbortController();
        running.add(own);
        const slow = setTimeout(() => { restNow(m); start(); }, next === 1 ? slowMs : slowMs / 2);
        const silent = setTimeout(() => own.abort(new Error(`${m.modelId} did not answer in ${timeoutMs}ms`)), timeoutMs);
        const done = () => { clearTimeout(slow); clearTimeout(silent); running.delete(own); };

        Promise.resolve(call(m, caller ? AbortSignal.any([caller, own.signal]) : own.signal)).then((result) => {
          done();
          if (over) return;
          over = true;
          running.forEach((other) => other.abort(new Error("Another model answered first")));
          onUse(m.modelId);
          resolve(result);
        }, (err) => {
          done();
          if (over) return;
          if (caller?.aborted) { over = true; return reject(err); } // the user left; don't try the next model
          console.warn(`Genie: ${m.modelId} failed, trying next.`, err instanceof Error ? err.message.slice(0, 200) : err);
          const retryAfter = rateLimitWait(err);
          if (retryAfter !== null) { wait = Math.min(wait ?? MAX_WAIT_MS, retryAfter); restNow(m); }
          if (next < line.length) start();
          else if (!running.size) reject(new RoundFailed(err, wait));
        });
      }
      start();
    });
  }

  async function attempt<T>(caller: AbortSignal | undefined, call: Call<T>): Promise<T> {
    try {
      return await round(call, caller);
    } catch (err) {
      if (!(err instanceof RoundFailed)) throw err;
      if (err.wait === null) throw err.cause;
      console.warn(`Genie: every model failed, retrying in ${err.wait}ms`);
      await new Promise((r) => setTimeout(r, err.wait!));
      return round(call, caller).catch((again) => { throw again instanceof RoundFailed ? again.cause : again; });
    }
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

/** Every model failed. `wait` = how long until a rate-limited one may answer, or null if none was. */
class RoundFailed extends Error {
  constructor(cause: unknown, readonly wait: number | null) { super("Every model failed", { cause }); }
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
