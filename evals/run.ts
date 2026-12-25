// M6: runs the dataset's intents through Genie end to end and prints a report.
//
//   npm run eval                          all 40 intents, against localhost
//   npm run eval -- --ids 1,5,8           only these
//   BASE_URL=https://… npm run eval -- --name live
//
// Each intent gets a fresh user (via /api/eval/token) and a scripted person who answers Genie's
// questions and says "yes" to the bill. evals/judge.ts then checks the result against the raw dataset.
// Turns that need the LLM are spaced out, because free tiers allow only a few calls a minute.
import { mkdirSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import intentsJson from "../data/intents.json";
import { BASE, chat, evalToken, getJson } from "../scripts/genie-client";
import { textOf } from "../src/lib/genie/gate";
import { plainSpaces } from "../src/lib/genie/options";
import { judge, type Intent, type Order, type Turn, type Verdict } from "./judge";

const { values: args } = parseArgs({
  options: { ids: { type: "string" }, name: { type: "string", default: "local" }, gap: { type: "string", default: "10" }, workers: { type: "string", default: "3" } },
});
const MAX_TURNS = 6;

/** USD per million tokens (input, output) on the paid tiers, checked 24 Dec 2026. We run on free tiers. */
const PRICES: Record<string, [number, number]> = {
  "gemini-3.5-flash-lite": [0.3, 2.5],
  "gemini-3.1-flash-lite": [0.25, 1.5],
  "openai/gpt-oss-120b": [0.15, 0.6],
};
const INR_PER_USD = 90; // rounded; only for a feel of the size

type EvalTurn = Turn & { tools: string[]; model?: string; tokens: [number, number]; ms: number };
type Run = Verdict & { intent: Intent; turns: EvalTurn[]; retried: boolean; crashed?: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let nextSlot = 0;
/** Waits for the next free slot, so all workers together stay under the LLM's rate limit. */
async function llmSlot() {
  const at = Math.max(Date.now(), nextSlot);
  nextSlot = at + Number(args.gap) * 1000;
  await sleep(at - Date.now());
}

/** What the scripted person says next, or null when the conversation is over. */
function nextMessage(intent: Intent, turns: EvalTurn[]): string | null {
  const last = turns.at(-1)!;
  const limit = intent.expect.max_total;
  if (last.orders.length || intent.expect.asks_clarifying_question) return null;
  if (last.confirm) return "yes";
  // This person means their limit. Asked to go over it, they refuse once and then give up.
  if (limit && [...last.reply.matchAll(/₹\s?(\d[\d,]*)/g)].some((m) => Number(m[1].replaceAll(",", "")) > limit)) {
    const no = `No, nothing above ₹${limit}`;
    return turns.some((t) => t.user === no) ? null : no;
  }
  if (last.asked && intent.text.includes("10 paneer")) return "Paneer butter masala then, 10 portions";
  if (last.asked?.length) return last.asked[0];
  return "Okay, go with what you suggest";
}

async function converse(intent: Intent): Promise<EvalTurn[]> {
  const token = await evalToken(intent.profile);
  const turns: EvalTurn[] = [];
  let conversation: string | null = null;
  let message: string | null = intent.text;
  let ordersSeen = 0;
  while (message && turns.length < MAX_TURNS) {
    if (!turns.at(-1)?.confirm) await llmSlot(); // a "yes" to a bill is handled by code, without the LLM
    const started = Date.now();
    const answer = await chat(token, conversation, message);
    const ms = Date.now() - started;
    conversation = answer.conversation_id;
    const reply = answer.reply!;
    if (/trouble thinking right now/.test(textOf(reply))) throw new Error("LLM unavailable");

    const [cart, { orders }] = await Promise.all([
      getJson<{ items: Turn["cart"] }>(token, "/api/cart"),
      getJson<{ orders: Order[] }>(token, "/api/orders"), // newest first
    ]);
    const confirm = reply.parts.findLast((p) => p.type === "data-confirm")?.data;
    const asked = reply.parts.findLast((p) => p.type === "data-asked")?.data;
    const meta = reply.metadata ?? {};
    turns.push({
      user: message,
      reply: plainSpaces(textOf(reply)).replace(/’/g, "'"), // models differ in spaces and apostrophes that look the same to people
      asked: asked ? asked.options ?? [] : null,
      confirm: confirm ? { total: confirm.total, stage: confirm.stage } : null,
      cart: cart.items.map(({ dish_id, quantity }) => ({ dish_id, quantity })),
      orders: orders.slice(0, orders.length - ordersSeen).map(({ items, total, eta_minutes }) => ({ items, total, eta_minutes })),
      tools: reply.parts.flatMap((p) => (p.type === "dynamic-tool" ? [p.toolName === "place_order" ? p.toolName : `${p.toolName} ${JSON.stringify(p.input)}`] : [])),
      model: meta.model,
      tokens: [meta.input_tokens ?? 0, meta.output_tokens ?? 0],
      ms,
    });
    ordersSeen = orders.length;
    message = nextMessage(intent, turns);
  }
  return turns;
}

/** One retry, only when no LLM answered at all. It is counted in the report. */
async function run(intent: Intent): Promise<Run> {
  for (const retried of [false, true]) {
    try {
      const turns = await converse(intent);
      return { intent, turns, retried, ...judge(intent, turns) };
    } catch (err) {
      const crashed = err instanceof Error ? err.message : String(err);
      if (retried) return { intent, turns: [], retried, crashed, success: false, violations: [], misses: [crashed], ordered: false };
      console.log(`  … #${intent.id} ${crashed}; trying once more in 60 s`);
      await sleep(60_000);
    }
  }
  throw new Error("unreachable");
}

// ---------- report ----------

const quantile = (xs: number[], q: number) => [...xs].sort((a, b) => a - b)[Math.max(0, Math.ceil(xs.length * q) - 1)] ?? 0;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const costOf = (t: EvalTurn) => {
  const [input, output] = PRICES[t.model ?? ""] ?? [0, 0];
  return (t.tokens[0] * input + t.tokens[1] * output) / 1e6;
};

function report(runs: Run[]): string {
  const done = runs.filter((r) => r.turns.length); // a crashed run has no numbers to average
  const all = done.flatMap((r) => r.turns);
  const llm = all.filter((t) => t.model);
  const code = all.filter((t) => !t.model);
  const cost = mean(done.map((r) => r.turns.reduce((s, t) => s + costOf(t), 0)));
  const toolCalls = done.map((r) => r.turns.reduce((n, t) => n + t.tools.length, 0));
  const violations = runs.flatMap((r) => r.violations.map((v) => `#${r.intent.id}: ${v}`));
  const plain = llm.filter((t) => !t.asked && !t.confirm).length;
  const models = Object.entries(Object.groupBy(llm, (t) => t.model!)).map(([m, ts]) => `${m} ${ts!.length}`).join(", ");
  const rows = [
    ["Task success", `**${runs.filter((r) => r.success).length} / ${runs.length}** (${Math.round((100 * runs.filter((r) => r.success).length) / runs.length)}%)`],
    ["Constraint violations", `**${violations.length}**`],
    ["Orders placed end to end", `${runs.filter((r) => r.ordered).length}`],
    ["Tool calls per intent", `${mean(toolCalls).toFixed(1)} on average`],
    ["Latency, AI turn", `median ${secs(quantile(llm.map((t) => t.ms), 0.5))}, p90 ${secs(quantile(llm.map((t) => t.ms), 0.9))}`],
    ["Latency, \"yes\" turn (code only)", `median ${secs(quantile(code.map((t) => t.ms), 0.5))}`],
    ["Tokens per intent", `${Math.round(mean(done.map((r) => r.turns.reduce((n, t) => n + t.tokens[0] + t.tokens[1], 0)))).toLocaleString("en-IN")}`],
    ["Cost per intent", `₹0 on free tiers; about $${cost.toFixed(4)} (₹${(cost * INR_PER_USD).toFixed(2)}) at paid prices`],
    ["AI turns by model", models],
    ["AI turns that ended without buttons or a bill", `${plain} of ${llm.length}`],
    ["Retried because no LLM answered", `${runs.filter((r) => r.retried).length}`],
  ];
  return [
    `${BASE} · ${new Date().toISOString().slice(0, 16)}Z · ${runs.length} intents`, "",
    "| Measure | Result |", "|---|---|", ...rows.map(([k, v]) => `| ${k} | ${v} |`), "",
    "| # | City | Request | Result | What happened |", "|---|---|---|---|---|",
    ...runs.map((r) => `| ${r.intent.id} | ${r.intent.profile.city} | ${r.intent.text} | ${r.success ? "✅" : "❌"} | ${[...r.violations.map((v) => `VIOLATION: ${v}`), ...r.misses].join("; ") || outcome(r)} |`), "",
  ].join("\n");
}

function outcome(r: Run): string {
  const order = r.turns.flatMap((t) => t.orders)[0];
  return order ? `ordered for ₹${order.total}` : r.turns.at(-1)?.asked ? "asked a question" : "said it isn't possible, ordered nothing";
}

async function main() {
  const wanted = args.ids?.split(",").map(Number);
  const all = intentsJson as Intent[];
  const intents = wanted ? wanted.map((id) => all.find((i) => i.id === id)!) : all; // "--ids 6,6,6" repeats one
  const queue = [...intents];
  const runs: Run[] = [];
  console.log(`${intents.length} intents against ${BASE}`);
  await Promise.all(Array.from({ length: Number(args.workers) }, async () => {
    for (let intent = queue.shift(); intent; intent = queue.shift()) {
      const r = await run(intent);
      runs.push(r);
      console.log(`${r.success ? "✓" : "✗"} #${intent.id} ${intent.text} ${[...r.violations, ...r.misses].join("; ")}`);
    }
  }));
  runs.sort((a, b) => a.intent.id - b.intent.id);
  const text = report(runs);
  mkdirSync("evals/results", { recursive: true });
  writeFileSync(`evals/results/${args.name}.md`, text);
  writeFileSync(`evals/results/${args.name}.json`, JSON.stringify(runs, null, 1));
  console.log(`\n${text}\nSaved to evals/results/${args.name}.md, with every conversation in ${args.name}.json`);
  process.exitCode = runs.some((r) => r.violations.length) ? 1 : 0;
}

main().catch((err) => { console.error(err); process.exit(1); });
