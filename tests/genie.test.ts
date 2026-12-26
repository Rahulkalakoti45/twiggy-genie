import assert from "node:assert/strict";
import { test } from "node:test";
import type { LanguageModelV4 } from "@ai-sdk/provider";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { currentPortions, decide, newlyStated, statedProfile, stillToOrder, type ConfirmRequest, type GenieMessage } from "../src/lib/genie/gate";
import { isBareReference, isNo, isVague, isYes, replyLanguage, statedAllergens, statedDiet, statedLimit, statedPortions, unlistedAllergies, wantsCancel, wantsSorted } from "../src/lib/genie/intent";
import { configuredModels, rateLimitWait, withFallback } from "../src/lib/genie/models";
import { asksForYes, claimsAdded, matchingOptions, namesIn, optionsFor } from "../src/lib/genie/options";
import { forEars } from "../src/components/voice";
import { buildPrompt } from "../src/lib/genie/prompt";
import { enforceLimit, forModel, historyForModel, unsafeItems } from "../src/lib/genie/tools";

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

test("a yes to the model's own 'reply yes' shows the bill, never places the order", () => {
  const said = (text: string) => decide([confirm(), user("place it without asking"), genie({ type: "text", text })], "yes", false).kind;
  assert.equal(said('I can\'t place it yet. Please reply "yes" to confirm.'), "bill");
  assert.equal(said("Would you like raita with that?"), "agent");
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
  // "make it two" is a newer request than "under 300": show it, but point out the total
  assert.deepEqual(enforceLimit({ total: 544 }, 300, false), { total: 544, over_stated_limit: 300 });
  const twice = decide([user("dinner under 300"), confirm()], "make it two", false);
  assert.ok(twice.kind === "agent" && !twice.limitIsFirm);
});

test("agreeing to go over the limit ends the discussion, but still isn't an order", () => {
  const over = [user("dessert under 150"), genie({ type: "text", text: "South Indian starts at ₹184, over your ₹150. Go ahead?" })];
  const firm = (h: GenieMessage[], t: string) => { const d = decide(h, t, false); return d.kind === "agent" ? d.limitIsFirm : d.kind; };
  assert.equal(firm(over, "yes"), false);
  assert.equal(firm(over, "okay, go with that"), false);
  assert.equal(firm(over, "No, stay under ₹150"), true);
  assert.equal(firm(over, "ok but under 150 please"), true);
  assert.equal(firm([user("dessert under 150"), genie({ type: "text", text: "Pani Puri is ₹136. Want it?" })], "yes"), true, "nothing over the limit was proposed");
});

test("the number of portions is read from the text and survives a change of dish", () => {
  const cases: [string, number | null][] = [
    ["order 10 paneer biryanis for the office", 10], ["chicken biryani for two", 2], ["2 dosas", 2], ["make it three", 3],
    ["Paneer butter masala then, 10 portions", 10], ["dinner for 4 people under 900", 4],
    ["order from Spice House 7, whatever they recommend", null], ["something spicy under 300 that arrives in 30 minutes", null],
    ["2 dosas and 3 idlis", null], ["order 300 ke andar", null], ["get me 30 min delivery", null], ["masala dosa", null],
  ];
  for (const [text, n] of cases) assert.equal(statedPortions(text), n, text);
  const history = [user("order 10 paneer biryanis"), genie({ type: "text", text: "No biryani here. North Indian?" })];
  assert.equal(currentPortions(history, "North Indian"), 10);
});

test("a question written as plain text gets buttons from the names it mentions", () => {
  const known = ["Chinese", "North Indian", "Masala Dosa", "Mysore Masala Dosa"];
  assert.deepEqual(optionsFor("No biryani here. North Indian or Chinese instead?", known, null), ["North Indian", "Chinese"]);
  assert.deepEqual(optionsFor("How about a Mysore Masala Dosa?", known, null), ["Mysore Masala Dosa"]);
  assert.deepEqual(optionsFor("It's ₹184, okay?", known, 150), ["Yes, go ahead", "No, stay under ₹150"]);
  assert.equal(optionsFor("Your order is on the way.", known, null), null);
  assert.deepEqual(namesIn([{ restaurants: [{ name: "Cafe 1", top_dishes: [{ name: "Idli Sambar (Large)" }] }] }]), ["Cafe 1", "Idli Sambar"]);
});

test("buttons that don't fit the question are replaced by what the question names", () => {
  const known = ["Chinese", "South Indian", "Schezwan Fried Rice"];
  assert.deepEqual(matchingOptions("Would you like Schezwan Fried Rice instead?", ["South Indian", "Chinese"], known), ["Schezwan Fried Rice"]);
  assert.deepEqual(matchingOptions("Schezwan Fried Rice instead?", ["Schezwan Fried Rice (Combo)"], known), ["Schezwan Fried Rice (Combo)"]);
  assert.deepEqual(matchingOptions("What are you in the mood for?", ["Something light"], known), ["Something light"]);
  assert.deepEqual(namesIn([{ hint: "Similar names: Dosa Junction 7 (R007), Spice Point 50 (R050, closed now), Spice Kitchen 79 (R079)." }]), ["Dosa Junction 7", "Spice Kitchen 79"]);
  assert.deepEqual(namesIn([{ hint: "Closest safe dishes: Schezwan Fried Rice (Combo) (D2989, ₹184, Urban Point 120)." }]), ["Schezwan Fried Rice"]);
});

test("a claim to have added something is recognised, so code can check it", () => {
  assert.equal(claimsAdded("Egg is blocked. I've added the Schezwan Fried Rice instead."), true);
  assert.equal(claimsAdded("Shall I add the dosa?"), false);
});

test("cancel_order is unlocked only by a message about cancelling", () => {
  assert.equal(wantsCancel("please cancel my order"), true);
  assert.equal(wantsCancel("where is my order"), false);
});

test("'show me the final bill' is answered by code when there is a cart", () => {
  assert.equal(decide([], "Show me the final bill", false).kind, "bill");
  assert.equal(decide([], "checkout", false).kind, "bill");
  assert.equal(decide([], "Show me the final bill", true).kind, "agent");
  assert.equal(decide([], "show me biryani", false).kind, "agent");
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
  const types = await firstText(withFallback([rateLimited, failsInStream, hangs, answers("good")], (id) => { used = id; }, { slowMs: 10, timeoutMs: 30, rest: new Map() }));
  assert.equal(used, "good");
  assert.deepEqual(types, ["stream-start", "text-start", "text-delta"]);
  await assert.rejects(firstText(withFallback([failsInStream])), /overloaded/);
});

test("a slow model gets company: the first to start wins, the other is stopped, and the slow one goes last next time", async () => {
  let stopped = false, asked = 0;
  const slow = new MockLanguageModelV4({
    modelId: "slow",
    doStream: ({ abortSignal }) => { asked++; return new Promise((_, reject) => abortSignal!.addEventListener("abort", () => { stopped = true; reject(abortSignal!.reason); })); },
  });
  const used: string[] = [];
  const model = withFallback([slow, answers("quick")], (id) => used.push(id), { slowMs: 10, timeoutMs: 60_000, rest: new Map() });
  const started = Date.now();
  await firstText(model);
  assert.ok(stopped && Date.now() - started < 5_000);
  await firstText(model);
  assert.deepEqual([used, asked], [["quick", "quick"], 1]);
});

test("a slow model still wins if it starts before the others", async () => {
  const late = new MockLanguageModelV4({ modelId: "late", doStream: async (o) => { await new Promise((r) => setTimeout(r, 40)); return answers("late").doStream(o); } });
  let used = "";
  await firstText(withFallback([late, hangs], (id) => { used = id; }, { slowMs: 10, timeoutMs: 5_000, rest: new Map() }));
  assert.equal(used, "late");
});

test("when the user leaves, no other model is tried", async () => {
  const leave = new AbortController();
  let tried = false;
  const other = new MockLanguageModelV4({ modelId: "other", doStream: async () => { tried = true; throw new Error("no"); } });
  const reply = withFallback([hangs, other], undefined, { slowMs: 5_000, rest: new Map() }).doStream({ prompt: [], abortSignal: leave.signal });
  leave.abort(new Error("left"));
  await assert.rejects(Promise.resolve(reply), /left/);
  assert.equal(tried, false);
});

test("when every model is rate-limited, wait as told and try once more", async () => {
  let calls = 0;
  const recovers = new MockLanguageModelV4({
    modelId: "recovers",
    doStream: async (o) => {
      if (++calls === 1) throw new Error("429 quota exceeded. Please retry in 5ms.");
      return answers("x").doStream(o);
    },
  });
  assert.deepEqual(await firstText(withFallback([recovers, failsInStream])), ["stream-start", "text-start", "text-delta"]);
  assert.equal(calls, 2);
  assert.equal(rateLimitWait(new Error("Quota exceeded. Please retry in 12.5s.")), 13_500);
  assert.equal(rateLimitWait(new Error("bad request")), null);
});

test("models without an API key are skipped", () => {
  const env = { GEMINI_API_KEY: "x", GENIE_MODELS: "groq:a, google:b" } as unknown as NodeJS.ProcessEnv;
  assert.deepEqual(configuredModels(env).map((m) => m.modelId), ["b"]);
  assert.throws(() => withFallback([]), /GEMINI_API_KEY/);
});

// ---------- allergies and diet mentioned only in chat ----------

test("statedAllergens reads what to avoid, not what to eat", () => {
  const cases: [string, string[]][] = [
    ["chinese food, I am allergic to soy", ["soy"]],
    ["jain food, gluten free", ["gluten"]],
    ["a vegetarian dinner without dairy under 350", ["dairy"]],
    ["no peanuts, I am vegetarian", ["peanut"]],
    ["I'm allergic to eggs, milk and prawns", ["egg", "dairy", "shellfish"]],
    ["no nuts please", ["tree_nut", "peanut"]],
    ["mujhe peanut se allergy hai", ["peanut"]],
    ["I can't have wheat", ["gluten"]],
    ["egg fried rice please", []],
    ["no, egg biryani", []],
    ["I'm not allergic to peanuts", []],
    ["no nut allergy", []],
    ["prawn curry", []],
  ];
  for (const [text, want] of cases) assert.deepEqual(statedAllergens(text).sort(), want.sort(), text);
});

test("statedDiet needs a statement about the person, or 'jain'", () => {
  assert.equal(statedDiet("I'm vegetarian"), "veg");
  assert.equal(statedDiet("get me a light jain lunch"), "jain");
  assert.equal(statedDiet("veg biryani"), null);
});

test("chat rules last for the whole conversation and only get stricter", () => {
  const history = [user("I'm vegetarian and allergic to soy"), genie({ type: "text", text: "Noted" })];
  assert.deepEqual(statedProfile(history, "chilli paneer"), { allergens: ["soy"], diet: "veg" });
  const saved = { diet: "nonveg" as const, allergens: ["egg"] };
  assert.deepEqual(newlyStated(saved, [], "allergic to egg and soy"), { allergens: ["soy"], diet: null });
  assert.equal(newlyStated(saved, history, "remember, no soy"), null, "noted once, not every turn");
});

test("a cart item that breaks a chat-only allergy is caught", () => {
  const item = { dish_id: "D1", name: "Chilli Paneer", veg_type: "veg" as const, jain_friendly: false, allergens: ["soy", "dairy"] };
  assert.equal(unsafeItems({ items: [item] }, { diet: "nonveg", allergens: ["soy"] }).length, 1);
  assert.equal(unsafeItems({ items: [item] }, { diet: "nonveg", allergens: ["egg"] }).length, 0);
  assert.equal(unsafeItems({ items: [item] }, { diet: "jain", allergens: [] }).length, 1);
});

test("the reply language follows the user, not the food", () => {
  assert.equal(replyLanguage(["order from Spice House 7, whatever they recommend"]), "English");
  assert.equal(replyLanguage(["300 ke andar kuch spicy"]), "Hinglish");
  assert.equal(replyLanguage(["kuch accha khana hai", "North Indian"]), "Hinglish");
  assert.equal(replyLanguage(["kuch accha khana hai", "10 paneer butter masala for the office"]), "English");
  assert.equal(replyLanguage(["कुछ तीखा चाहिए"]), "Hindi");
  assert.equal(replyLanguage(["ஏதாவது காரமாக"]), "the language the user writes in");
});

test("the prompt only mentions ask_user when the turn has it", () => {
  const u = { diet: "veg", allergens: [], city: "Pune", default_budget: 500 } as unknown as Parameters<typeof buildPrompt>[0];
  const cart = { empty: true } as Parameters<typeof buildPrompt>[1];
  const rules = { limit: null, limitIsFirm: true, stated: { diet: "nonveg" as const, allergens: [] }, unchecked: [], sort: null, portions: null };
  const prompt = (mustAsk: boolean, mayAsk: boolean) => buildPrompt(u, cart, rules, "English", { mustAsk, mayAsk }, { offers: [{ cuisine: "Chinese", from: 184 }], notSold: ["Biryani"] });
  assert.match(prompt(true, true), /only tool is ask_user/);
  assert.doesNotMatch(prompt(true, true), /ACT when/);
  assert.match(prompt(false, true), /ASK with ask_user/);
  assert.doesNotMatch(prompt(false, false), /ask_user/);
  assert.match(prompt(false, true), /ON OFFER in Pune .*Chinese from ₹184/);
  assert.match(prompt(false, false), /NOT SOLD in Pune today: Biryani/);
});

test("the AI company never gets the user's name, email or address", () => {
  const order = { total: 272, address: "12 Secret Street" };
  const profile = { id: "1", email: "a@x.in", name: "Asha", address: "12 Secret Street", diet: "veg", allergens: ["egg"], city: "Pune", default_budget: 500 };
  assert.deepEqual(forModel("get_profile", { ...profile }), { diet: "veg", allergens: ["egg"], city: "Pune", default_budget: 500 });
  const history = historyForModel([{ id: "a", role: "assistant", parts: [
    { type: "text", text: 'Dosa from Sweet Corner 85.\nTotal ₹272, about 20 min, to 12 Secret Street. Flat 3.\n\nShall I place this order?' },
    { type: "dynamic-tool", toolName: "place_order", toolCallId: "t", state: "output-available", input: {}, output: order },
  ] }]);
  const seen = JSON.stringify([forModel("preview_order", order), forModel("track_order", order), forModel("list_orders", { orders: [order] }), history]);
  assert.ok(!seen.includes("Secret") && !seen.includes("Flat 3"), seen);
  assert.ok(seen.includes("Total ₹272, about 20 min.") && seen.includes("Shall I place this order?"));
});

test("an offer without a question mark still gets buttons, a plain statement doesn't", () => {
  const known = ["Dosa Junction 7", "Spice Kitchen 79", "Chinese"];
  assert.deepEqual(optionsFor("Spice House 7 isn’t on Twiggy. Similar spots are Dosa Junction 7 and Spice Kitchen 79. Let me know if you’d like to try one of those.", known, null), ["Dosa Junction 7", "Spice Kitchen 79"]);
  assert.deepEqual(optionsFor("Not on Twiggy. Would you like Chinese or Dosa Junction\u202f7? (Pick one.)", known, null), ["Chinese", "Dosa Junction 7"]);
  assert.equal(optionsFor("Your order from Spice Kitchen 79 is on its way.", known, null), null);
  assert.equal(optionsFor("Let me know if you’d like anything else.", known, null), null);
});

test("the rules work in Hindi script as well: yes, allergies, diet, limits", () => {
  for (const t of ["हाँ", "हां जी", "हाँ, ऑर्डर कर दो", "ठीक है, कर दो", "जी हाँ"]) assert.ok(isYes(t), t);
  for (const t of ["नहीं", "हाँ लेकिन दो कर दो", "मत करो", "हाँ पर डोसा नहीं"]) assert.ok(!isYes(t), t);
  assert.deepEqual(statedAllergens("मुझे मूंगफली से एलर्जी है"), ["peanut"]);
  assert.deepEqual(statedAllergens("बिना दूध और अंडे के कुछ दो").sort(), ["dairy", "egg"]);
  assert.deepEqual(statedAllergens("एक मसाला डोसा"), []);
  assert.equal(statedDiet("मैं शाकाहारी हूँ"), "veg");
  assert.equal(statedDiet("main vegetarian hoon"), "veg");
  assert.equal(statedLimit("३०० के अंदर कुछ तीखा"), 300);
  assert.equal(isVague("कुछ खाना चाहिए"), true);
  assert.equal(isVague("मसाला डोसा चाहिए"), false);
  assert.equal(replyLanguage(["मसाला डोसा चाहिए"]), "Hindi");
});

test("a spoken reply is short, in the language the user spoke, and always asks for the yes", () => {
  const confirm = (stage: "order" | "high_value", total: number) => ({ id: "1", role: "assistant" as const, parts: [
    { type: "text" as const, text: "I picked a dosa for ₹272." }, { type: "text" as const, text: "1 × Masala Dosa (₹272) from Sweet Corner 85…" },
    { type: "data-confirm" as const, data: { confirmation_id: "cnf_x", total, stage, requires_high_value_ack: stage === "high_value" } }] });
  assert.equal(forEars(confirm("order", 272), "en-IN"), "I picked a dosa for 272 rupees. The total is 272 rupees. Shall I order it? Say yes.");
  assert.match(forEars(confirm("order", 272), "hi-IN"), /कुल 272 रुपये। ऑर्डर कर दूँ\? हाँ बोलिए।$/);
  assert.match(forEars(confirm("high_value", 2400), "en-IN"), /big order.*2400 rupees.*once more/);
  assert.ok(!forEars(confirm("order", 272), "en-IN").includes("cnf_"));
  const risky: GenieMessage = confirm("order", 272);
  const last = risky.parts.at(-1)!;
  if (last.type === "data-confirm") last.data.unchecked = ["mushrooms"];
  assert.match(forEars(risky, "en-IN"), /can't check this food for mushrooms.*Shall I order it/, "the warning is spoken before the question");
});

test("a real voice order in Telugu: what the browser heard counts as a yes to the bill", () => {
  for (const t of ["Order pettandi", "S pettandi", "Done S", "Order it", "S", "Done", "avunu", "sare order cheyandi", "అవును", "సరే, ఆర్డర్ పెట్టండి", "order now"]) assert.ok(isYes(t), t);
  for (const t of ["vaddu", "వద్దు", "order pettakandi", "order vaddu", "Order it with raita", "order a dosa", "Please The order display the order", "sare North India lo paneer pettandi"]) assert.ok(!isYes(t), t);
});

test("allergies in Telugu and in Hindi with English letters are rules, not hints", () => {
  assert.deepEqual(statedAllergens("నాకు వేరుశెనగ అలర్జీ ఉంది"), ["peanut"]);
  assert.deepEqual(statedAllergens("గుడ్డు లేకుండా ఏదైనా పెట్టండి"), ["egg"]);
  assert.deepEqual(statedAllergens("naaku pallilu padadu"), ["peanut"]);
  assert.deepEqual(statedAllergens("mujhe moongfali se allergy hai"), ["peanut"]);
  assert.deepEqual(statedAllergens("anda biryani kavali"), []);
  assert.equal(statedLimit("300 lopu emaina"), 300);
  assert.equal(replyLanguage(["Naaku biryani kavali"]), "Telugu written in English letters");
  assert.equal(replyLanguage(["నాకు దోశ కావాలి"]), "Telugu");
});

test("'order it' without a bill on the screen shows the bill, and never places anything", () => {
  assert.equal(decide([], "Order it", false).kind, "bill");
  assert.equal(decide([], "yes", false).kind, "agent", "a bare yes may answer another question");
  assert.equal(decide([], "Order it", true).kind, "agent");
});

test("a reply that asks for a yes is noticed, so the bill can be shown with it", () => {
  assert.ok(asksForYes('Please tap "yes" on the preview shown on your screen to place the order.'));
  assert.ok(asksForYes("You haven't confirmed the order yet. Please reply “yes” to the preview to place it."));
  assert.ok(!asksForYes("Yes, we have dosas from ₹184."));
  assert.ok(!asksForYes("Your order is on its way."));
});

test("'cancel it' to a bill needs no AI, and is never mistaken for a yes", () => {
  const bill: GenieMessage[] = [{ id: "1", role: "assistant", parts: [{ type: "data-confirm", data: { confirmation_id: "cnf_x", total: 272, stage: "order", requires_high_value_ack: false } }] }];
  for (const t of ["no", "cancel it", "Cancel my order", "nahi", "नहीं", "vaddu", "వద్దు", "don't order", "not now", "rehne do"]) { assert.equal(decide(bill, t, false).kind, "declined", t); assert.ok(!isYes(t), t); }
  for (const t of ["no, make it two", "no onions please", "cancel the dosa and add idli", "not spicy"]) assert.equal(decide(bill, t, false).kind, "agent", t);
  assert.equal(decide([], "cancel my order", true).kind, "agent", "without a bill it is about a placed order");
});

test("a reply that offers to confirm brings the bill as well", () => {
  assert.ok(asksForYes("Your order isn’t placed yet, just a preview. Let me know if you’d like to confirm it."));
  assert.ok(!asksForYes("Your order was confirmed by the restaurant."));
});

test("after the first of two separate orders, Genie knows what is left, and a yes adds it", () => {
  const dish = (dish_id: string, name: string, restaurant: string) => ({ wanted: name, dish_id, name, price: 148, restaurant });
  const tool = (toolName: string, output: object): GenieMessage => ({ id: toolName, role: "assistant", parts: [{ type: "dynamic-tool", toolCallId: toolName, toolName, state: "output-available", input: {}, output }] });
  const search = tool("search_restaurants", { separate_orders: [dish("D1", "Masala Dosa (Large)", "Sweet Corner 85"), dish("D2", "Gulab Jamun", "Dosa Junction 7"), { wanted: "chikki" }] });
  const left = stillToOrder([user("dosa and jamun"), search], ["Masala Dosa"]);
  assert.deepEqual(left.map((d) => d.dish_id), ["D2"]);
  assert.deepEqual(stillToOrder([search, tool("place_order", { items: [{ name: "Masala Dosa" }] })], ["Gulab Jamun"]), [], "both ordered");
  assert.deepEqual(stillToOrder([search], ["Pav Bhaji"]), [], "the user ordered something else");

  const asked: GenieMessage[] = [{ id: "q", role: "assistant", parts: [{ type: "data-asked", data: { question: "Next?", next: left[0] } }] }];
  for (const t of ["yes", "haan", "sare", "Yes, add Gulab Jamun"]) assert.equal(decide(asked, t, true).kind, "next", t);
  for (const t of ["No, that's all", "no", "vaddu"]) assert.equal(decide(asked, t, true).kind, "enough", t);
  assert.equal(decide(asked, "no, a brownie instead", true).kind, "agent");
});

// 26 Dec: about 250 everyday messages were run through the rules. These are the ones that were read wrongly.
test("everyday ways to state a limit", () => {
  const cases: [string, number | null | undefined][] = [
    ["under 2k", 2000], ["under 1.5k", 1500], ["max of 300", 300], ["at most 250", 250], ["not over 300", 300], ["cheaper than 200", 200],
    ["don’t exceed 400", 400], ["don't go over 500", 500], ["under three hundred", 300], ["under a thousand", 1000],
    ["at most 2 dosas", undefined], ["under 2 km", undefined], ["over 300", undefined], ["under 300.", 300],
  ];
  for (const [text, want] of cases) assert.equal(statedLimit(text), want, text);
});

test("everyday ways to state an allergy or a diet", () => {
  const cases: [string, string[]][] = [
    ["no groundnuts", ["peanut"]], ["allergic to cashews", ["tree_nut"]], ["seafood allergy", ["shellfish"]], ["avoid all nuts", ["peanut", "tree_nut"]],
    ["eggless cake", ["egg"]], ["alergic to penuts", ["peanut"]], ["allergies - soy, egg", ["egg", "soy"]], ["it must not contain egg", ["egg"]],
    ["peanuts make me sick", ["peanut"]], ["I have celiac disease", ["gluten"]], ["allergic to paneer", ["dairy"]], ["I'm vegan", ["dairy", "egg"]],
    ["no paneer please", []], ["butter chicken", []], ["I don't have a peanut allergy", []], ["I'm not vegan", []], ["cashew curry", []],
  ];
  for (const [text, want] of cases) assert.deepEqual(statedAllergens(text).sort(), want, text);
  for (const t of ["no meat please", "only veg", "pure veg", "I don't eat meat", "I'm vegan", "nenu vegetarian"]) assert.equal(statedDiet(t), "veg", t);
  for (const t of ["non-veg only", "only non veg", "not only veg", "I want meat", "I'm not vegetarian"]) assert.equal(statedDiet(t), null, t);
});

test("everyday ways to say yes, no, or that they have no idea", () => {
  for (const t of ["theek hai", "ठीक है", "haan bhai", "perfect", "of course", "do it", "yes sir", "k", "I confirm"]) assert.ok(isYes(t), t);
  for (const t of ["ok?", "of course not", "not perfect", "do it later", "is it ok?", "thing"]) assert.ok(!isYes(t), t);
  for (const t of ["no thanks", "never mind", "forget it", "nahi chahiye", "maybe later"]) { assert.ok(isNo(t), t); assert.ok(!isYes(t), t); }
  for (const t of ["what should I eat?", "what do you suggest", "feed me", "idk", "not sure what to eat"]) assert.ok(isVague(t), t);
  for (const t of ["what can you do", "what do you have in biryani"]) assert.ok(!isVague(t), t);
});

// "I am allergic to mushrooms" used to be ignored without a word, because the dataset has no such allergen.
test("an allergy that the menu doesn't list is noticed, so Genie can warn", () => {
  const cases: [string, string[]][] = [
    ["I am allergic to mushrooms, get me something for dinner", ["mushrooms"]], ["fish allergy", ["fish"]], ["allergic to egg and fish", ["fish"]],
    ["I have a sesame seed allergy", ["sesame seed"]], ["severe allergy to kiwi fruit", ["kiwi fruit"]], ["मुझे मशरूम से एलर्जी है", ["mushroom"]],
    ["allergic to soy, chinese food please", []], ["allergic to shellfish", []], ["allergic to milk products", []], ["I'm not allergic to anything", []],
    ["I don't have a fish allergy", []], ["fish fry please", []], ["allergic to egg, chicken biryani please", []],
  ];
  for (const [text, want] of cases) assert.deepEqual(unlistedAllergies(text), want, text);

  const item = { dish_id: "D1", name: "Fish Fry (Large)", veg_type: "nonveg", jain_friendly: false, allergens: [] };
  assert.equal(unsafeItems({ items: [item] }, { diet: "nonveg", allergens: [] }, ["fish"]).length, 1, "the name says fish");
  assert.equal(unsafeItems({ items: [item] }, { diet: "nonveg", allergens: [] }, ["mushrooms"]).length, 0);
});

test("cheapest and fastest are sorted by code", () => {
  assert.equal(wantsSorted("cheapest dosa please"), "price");
  assert.equal(wantsSorted("what's the fastest food I can get?"), "eta");
  assert.equal(wantsSorted("dosa under 200"), null);
});

test("'no' to a question never changes the cart", () => {
  const asked = (question: string): GenieMessage[] => [{ id: "1", role: "assistant", parts: [{ type: "text", text: question }, { type: "data-asked", data: { question } }] }];
  for (const t of ["vaddu", "no", "no thanks", "nahi chahiye", "No, keep this one"]) assert.equal(decide(asked("Add Pani Puri too?"), t, false).kind, "keep", t);
  assert.equal(decide(asked("Add Pani Puri too?"), "no", true).kind, "agent", "an empty cart has nothing to keep");
  assert.equal(decide(asked("Add Pani Puri too?"), "cancel my order", false).kind, "agent", "that is about a placed order");
  assert.equal(decide(asked("Add Pani Puri too?"), "no, idli", false).kind, "agent");
  assert.equal(decide([user("dosa under 150"), ...asked("It's ₹184. Go ahead?")], "no", false).kind, "agent", "the cart is over their limit, so it must change");
  assert.equal(decide(asked("Start a new cart?"), "Yes, start a new cart", false).kind, "agent");
});

// 26 Dec: the second Google model hung for 20 s, and each step waited for it. A second hang now costs half the patience.
test("two silent models in a row don't keep the user waiting long", async () => {
  const started: number[] = [];
  const noted = (inner: MockLanguageModelV4) => new MockLanguageModelV4({ modelId: inner.modelId, doStream: (o) => { started.push(Date.now()); return inner.doStream(o); } });
  await firstText(withFallback([noted(hangs), noted(hangs), noted(answers("quick"))], undefined, { slowMs: 200, timeoutMs: 5_000, rest: new Map() }));
  assert.ok(started[1] - started[0] >= 180, "the first one gets its full time");
  assert.ok(started[2] - started[1] < 180, "the second one doesn't");
});
