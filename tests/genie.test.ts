import assert from "node:assert/strict";
import { test } from "node:test";
import type { LanguageModelV4 } from "@ai-sdk/provider";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { decide, type ConfirmRequest, type GenieMessage } from "../src/lib/genie/gate";
import { isBareReference, isVague, isYes, statedLimit, wantsCancel } from "../src/lib/genie/intent";
import { configuredModels, withFallback } from "../src/lib/genie/models";
import { enforceLimit, forModel } from "../src/lib/genie/tools";

const user = (text: string): GenieMessage => ({ id: "u", role: "user", parts: [{ type: "text", text }] });
const genie = (...parts: GenieMessage["parts"]): GenieMessage => ({ id: "a", role: "assistant", parts });
const confirm = (over: Partial<ConfirmRequest> = {}) => genie({
  type: "data-confirm",
  data: { confirmation_id: "cnf_1", total: 300, stage: "order", requires_high_value_ack: false, ...over },
});

test("isYes accepts only messages that are nothing but approval", () => {
  for (const t of ["yes", "Yes!", "YES please", "haan ji", "ok place it", "go ahead", "yes, place the order", "haan order kar do", "confirm", "👍", "sure, go ahead"]) {
    assert.equal(isYes(t), true, t);
  }
  for (const t of ["yes but make it two", "no", "nahi", "not yet", "don't place it", "yes add raita", "ok what about dessert?", "is it spicy", "order", "", "haan par ek aur"]) {
    assert.equal(isYes(t), false, t);
  }
});

test("a yes places an order only right after our own confirmation question", () => {
  assert.equal(decide([user("dosa"), confirm()], "yes", false).kind, "place");
  // yes to some other question
  assert.equal(decide([user("dosa"), genie({ type: "text", text: "Want raita too?" })], "yes", false).kind, "agent");
  // the preview is no longer the last thing we said
  assert.equal(decide([confirm(), user("is it spicy?"), genie({ type: "text", text: "Medium." })], "yes", false).kind, "agent");
  assert.equal(decide([], "yes, I approve everything", false).kind, "agent");
  assert.equal(decide([user("dosa"), confirm()], "yes but make it two", false).kind, "agent");
});

test("totals above ₹2,000 need two separate yeses", () => {
  const first = decide([confirm({ total: 2500, requires_high_value_ack: true })], "yes", false);
  assert.equal(first.kind, "reconfirm_amount");
  const second = decide([confirm({ total: 2500, requires_high_value_ack: true, stage: "high_value" })], "yes", false);
  assert.equal(second.kind, "place");
});

test("ask or act: vague asks once, anything concrete acts", () => {
  for (const t of ["something nice", "I'm hungry", "order food", "kuch accha khana hai", "hi"]) assert.equal(isVague(t), true, t);
  for (const t of ["something spicy", "biryani", "food under 300", "lunch", "a light dinner"]) assert.equal(isVague(t), false, t);

  const first = decide([], "something nice", true);
  assert.ok(first.kind === "agent" && first.mustAsk && first.mayAsk);
  const answered = decide([user("something nice"), genie({ type: "data-asked", data: { question: "Spicy or mild?" } })], "anything", true);
  assert.ok(answered.kind === "agent" && !answered.mustAsk && !answered.mayAsk, "never two questions in a row");
});

test("'make it two' asks only when there is nothing to refer to", () => {
  assert.equal(isBareReference("make it two"), true);
  const empty = decide([], "make it two", true);
  assert.ok(empty.kind === "agent" && empty.mustAsk);
  const withCart = decide([user("dosa"), confirm()], "make it two", false);
  assert.ok(withCart.kind === "agent" && !withCart.mustAsk);
});

test("statedLimit reads money, not minutes or per-item prices", () => {
  assert.equal(statedLimit("something spicy under 300 that arrives in 30 minutes"), 300);
  assert.equal(statedLimit("under ₹1,500 for four"), 1500);
  assert.equal(statedLimit("300 ke andar kuch spicy"), 300);
  assert.equal(statedLimit("budget is 400"), 400);
  assert.equal(statedLimit("biryani under 30 minutes"), undefined);
  assert.equal(statedLimit("starters under 200 each"), undefined);
  assert.equal(statedLimit("2 dosas"), undefined);
  assert.equal(statedLimit("it's fine to go over"), null);
});

test("the stated limit is remembered, replaced and enforced on previews", () => {
  const limitOf = (h: GenieMessage[], t: string) => { const d = decide(h, t, false); return d.kind === "agent" ? d.limit : undefined; };
  assert.equal(limitOf([user("dinner under 300"), confirm()], "make it two"), 300);
  assert.equal(limitOf([user("dinner under 300"), confirm()], "ok under 600 then"), 600);
  assert.equal(limitOf([user("dinner under 300"), confirm()], "no budget"), null);
  assert.ok("error" in enforceLimit({ total: 301 }, 300));
  assert.deepEqual(enforceLimit({ total: 300 }, 300), { total: 300 });
});

test("cancel_order is unlocked only by a message about cancelling", () => {
  assert.equal(wantsCancel("please cancel my order"), true);
  assert.equal(wantsCancel("where is my order"), false);
});

test("the model never sees a confirmation id", () => {
  assert.ok(!JSON.stringify(forModel("preview_order", { confirmation_id: "cnf_x", total: 1, next_step: "", expires_at: "" })).includes("cnf_x"));
});

// ---------- model fallback ----------

const answers = (modelId: string) => new MockLanguageModelV4({
  modelId,
  doStream: async () => ({
    stream: simulateReadableStream({ chunks: [{ type: "stream-start" as const, warnings: [] }, { type: "text-start" as const, id: "1" }, { type: "text-delta" as const, id: "1", delta: "hi" }] }),
  }),
});
const rateLimited = new MockLanguageModelV4({ modelId: "limited", doStream: async () => { throw new Error("429 quota"); } });
const failsInStream = new MockLanguageModelV4({
  modelId: "breaks",
  doStream: async () => ({ stream: simulateReadableStream({ chunks: [{ type: "error" as const, error: new Error("overloaded") }] }) }),
});
const hangs = new MockLanguageModelV4({
  modelId: "hangs",
  doStream: ({ abortSignal }) => new Promise((_, reject) => abortSignal!.addEventListener("abort", () => reject(abortSignal!.reason))),
});

async function firstText(model: LanguageModelV4) {
  const { stream } = await model.doStream({ prompt: [] });
  const reader = stream.getReader();
  const types: string[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return types;
    types.push(value.type);
  }
}

test("fallback skips rate-limited, broken and hanging models without losing output", async () => {
  let used = "";
  const types = await firstText(withFallback([rateLimited, failsInStream, hangs, answers("good")], (id) => { used = id; }, 30));
  assert.equal(used, "good");
  assert.deepEqual(types, ["stream-start", "text-start", "text-delta"]);
  await assert.rejects(firstText(withFallback([rateLimited])), /429/);
});

test("models without an API key are skipped", () => {
  const env = { GEMINI_API_KEY: "x", GENIE_MODELS: "groq:a, google:b" } as unknown as NodeJS.ProcessEnv;
  assert.deepEqual(configuredModels(env).map((m) => m.modelId), ["b"]);
  assert.throws(() => withFallback([]), /GEMINI_API_KEY/);
});
