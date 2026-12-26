// One Genie turn: user text in, a stream of UI message chunks out.
//
// decide() (gate.ts) picks the path first, in code:
//   place             a real "yes" to our own question → we call place_order, no LLM involved
//   reconfirm_amount  first "yes" to a total above ₹2,000 → we ask again
//   bill              "show me the bill" → preview, no LLM needed
//   declined          "no", "cancel it" to a bill → nothing is ordered, the cart stays, no LLM needed
//   keep              "no" to any other question, with food in the cart → the cart stays, and we show it, no LLM needed
//   next              "yes" to the second dish of a request that needed two orders → added and shown, no LLM needed
//   usual             "my usual", "same as last time" → their past order, checked again, no LLM needed
//   agent             everything else → the LLM works with the MCP tools, minus place_order
import {
  convertToModelMessages, createUIMessageStream, generateId, hasToolCall, isStepCount, pruneMessages, streamText, toUIMessageStream,
  type LanguageModel, type StopCondition, type ToolSet, type UIMessageStreamWriter,
} from "ai";
import type { User } from "../auth";
import { viewCart } from "../commerce/cart";
import { cuisinesFor } from "../commerce/search";
import { eatersOf } from "../commerce/eaters";
import { getUsual } from "../commerce/usual";
import { HIGH_VALUE_THRESHOLD } from "../commerce/guardrails";
import { currentPortions, decide, isErrorOutput, newlyStated, NEXT_YES, statedProfile, stillToOrder, textOf, uncheckedAllergies, type CartView, type ConfirmRequest, type GenieMessage, type OrderView, type TurnMetadata } from "./gate";
import { rupees } from "../money";
import { replyLanguage, wantsSorted } from "./intent";
import { asksForYes, claimsAdded, matchingOptions, namedIn, namesIn, optionsFor, withoutSize } from "./options";
import { buildPrompt } from "./prompt";
import { connectTwiggy, foodsIn, historyForModel, type ToolOutput, type TurnRules, type Twiggy } from "./tools";

const MAX_STEPS = 10;
const HISTORY_MESSAGES = 12;
const UNSURE = "I lost the connection while placing that order, so I'm not sure it went through. Ask me \"where's my order?\" before trying again.";
const BUSY = "Sorry, I'm having trouble thinking right now. Nothing was ordered. Please try again in a minute.";

const standardQuestion = (cuisines: string[]) => ({ question: "What are you in the mood for?", options: ["Something spicy", "Something light", ...cuisines.slice(0, 2)] });

type Writer = UIMessageStreamWriter<GenieMessage>;

export type TurnInput = {
  user: User;
  token: string;
  mcpUrl: string;
  model: () => LanguageModel;
  history: GenieMessage[];
  text: string;
  /** Filled by the model wrapper with the id of the model that answered. */
  usedModel?: () => string | undefined;
  onSave: (messages: GenieMessage[]) => Promise<void>;
};

export function runTurn(input: TurnInput) {
  const started = Date.now();
  const userMessage: GenieMessage = { id: generateId(), role: "user", parts: [{ type: "text", text: input.text }] };
  const messages = [...input.history, userMessage];

  return createUIMessageStream<GenieMessage>({
    originalMessages: messages,
    generateId,
    onError: (err) => {
      console.error("Genie turn failed", err);
      return BUSY;
    },
    onEnd: ({ messages: all }) => input.onSave(all),
    execute: async ({ writer }) => {
      writer.write({ type: "start" });
      let twiggy: Twiggy | undefined;
      let placing = false;
      const stats: TurnMetadata = { steps: 0, tool_calls: 0, input_tokens: 0, output_tokens: 0 };
      try {
        const cart = await viewCart(input.user);
        const decision = decide(input.history, input.text, cart.empty);
        const rules: TurnRules = {
          limit: decision.kind === "agent" || decision.kind === "usual" ? decision.limit : null,
          limitIsFirm: decision.kind === "agent" && decision.limitIsFirm,
          stated: statedProfile(input.history, input.text),
          unchecked: uncheckedAllergies(input.history, input.text),
          sort: wantsSorted(input.text),
          portions: currentPortions(input.history, input.text),
        };

        if (decision.kind === "reconfirm_amount") {
          askHighValue(writer, decision.confirm);
        } else if (decision.kind === "enough") {
          say(writer, "Okay, that's all then. Enjoy your food!");
        } else if (decision.kind === "declined") {
          const { question, options } = standardQuestion((await cuisinesFor(input.user, rules.stated)).offers.map((o) => o.cuisine));
          say(writer, "Okay, nothing was ordered. Your cart is still there if you change your mind.");
          say(writer, question);
          writer.write({ type: "data-asked", data: { question, options } });
        } else {
          twiggy = await connectTwiggy(input.mcpUrl, input.token);
          if (decision.kind === "place") {
            placing = true;
            await place(writer, twiggy, input.history, decision.confirm, rules, stats);
          } else if (decision.kind === "bill" || decision.kind === "keep") {
            if (decision.kind === "keep") say(writer, "Okay, your cart stays as it is.");
            const preview = await callAndShow(writer, twiggy, rules, stats, "preview_order", {});
            if (isErrorOutput(preview)) say(writer, preview.error.message);
            else showPreview(writer, preview);
          } else if (decision.kind === "next") {
            const added = await callAndShow(writer, twiggy, rules, stats, "add_to_cart", { dish_id: decision.dish.dish_id });
            const preview = isErrorOutput(added) ? added : await callAndShow(writer, twiggy, rules, stats, "preview_order", {});
            if (isErrorOutput(preview)) say(writer, preview.error.message);
            else showPreview(writer, preview);
          } else if (decision.kind === "usual") {
            await orderUsual(writer, twiggy, input.user, decision.which, rules, stats);
          } else {
            const noted = newlyStated(input.user, input.history, input.text);
            if (noted) writer.write({ type: "data-noted", data: noted });
            const [onOffer, eaters, usual] = await Promise.all([cuisinesFor(input.user, rules.stated), eatersOf(input.user), getUsual(input.user)]);
            const cuisines = onOffer.offers.map((o) => o.cuisine);
            const language = replyLanguage(messages.filter((m) => m.role === "user").map(textOf));
            const turn = think(writer, twiggy, input, messages, decision, rules, cuisines, buildPrompt(eaters, cart, rules, language, decision, onOffer, usual), stats);
            // We already know a question is needed, so a failing model doesn't have to stop us.
            await (decision.mustAsk ? turn.catch((err) => {
              console.warn("Genie: the model couldn't ask, using the standard question", err);
              const standard = standardQuestion(cuisines);
              say(writer, standard.question);
              writer.write({ type: "data-asked", data: standard });
            }) : turn);
          }
        }
      } catch (err) {
        console.error("Genie turn failed", err);
        say(writer, placing ? UNSURE : BUSY); // never claim "nothing was ordered" when we can't know
      } finally {
        await twiggy?.close().catch(() => {});
      }
      writer.write({
        type: "finish",
        messageMetadata: { ...stats, model: stats.steps ? input.usedModel?.() : undefined, latency_ms: Date.now() - started },
      });
    },
  });
}

// ---------- the LLM path ----------

async function think(
  writer: Writer, twiggy: Twiggy, input: TurnInput, messages: GenieMessage[],
  decision: { mustAsk: boolean; mayAsk: boolean; mayCancel: boolean }, rules: TurnRules, cuisines: string[], instructions: string, stats: TurnMetadata,
) {
  const tools = await twiggy.toolsForModel(rules, decision.mustAsk, cuisines, (out) => updatePanels(writer, out));
  const activeTools = Object.keys(tools).filter(
    (name) => (name !== "ask_user" || decision.mayAsk) && (name !== "cancel_order" || decision.mayCancel),
  );

  const history = pruneMessages({
    messages: await convertToModelMessages(historyForModel(messages.slice(-HISTORY_MESSAGES)), { tools, ignoreIncompleteToolCalls: true }),
    reasoning: "all",
    toolCalls: "before-last-3-messages", // the prompt carries the live cart, so old results are dead weight
  });

  let failure: unknown;
  const result = streamText({
    model: input.model(),
    instructions,
    messages: history,
    tools,
    activeTools,
    prepareStep: ({ stepNumber }) =>
      decision.mustAsk && stepNumber === 0 ? { toolChoice: { type: "tool", toolName: "ask_user" }, activeTools: ["ask_user"] } : {},
    stopWhen: [isStepCount(MAX_STEPS), hasToolCall("ask_user"), previewReady],
    maxRetries: 0, // the fallback chain is our retry
    temperature: 0.3,
    onError: ({ error }) => { failure = error; }, // reported once, below
  });

  const chunks = toUIMessageStream({ stream: result.stream, sendStart: false, sendFinish: false, sendReasoning: false }).getReader();
  for (;;) {
    const { done, value: chunk } = await chunks.read();
    if (done) break;
    if (chunk.type === "error") throw new Error("The model stream failed", { cause: failure });
    writer.write(chunk as Parameters<Writer["write"]>[0]);
  }

  const steps = await result.steps;
  const usage = await result.usage;
  const calls = steps.flatMap((s) => s.toolCalls);
  Object.assign(stats, {
    steps: steps.length, tool_calls: calls.length,
    input_tokens: usage.inputTokens ?? 0, output_tokens: usage.outputTokens ?? 0,
  });

  await endTurn(writer, twiggy, stats, input.user, steps, { rules, mustAsk: decision.mustAsk, cuisines });
}

const NEW_CART = ["Yes, start a new cart", "No, keep this one"];
type Steps = Awaited<ReturnType<typeof streamText<ToolSet>>["steps"]>;

/** What ends the turn is written by code, so the question the user says "yes" to is always ours. */
async function endTurn(
  writer: Writer, twiggy: Twiggy, stats: TurnMetadata, user: User, steps: Steps,
  { rules, mustAsk, cuisines }: { rules: TurnRules; mustAsk: boolean; cuisines: string[] },
) {
  const last = steps.at(-1);
  const inputOf = (tool: string) => last?.toolCalls.find((c) => c.toolName === tool)?.input as Record<string, unknown> | undefined;
  const safe = (name: string) => !foodsIn(name, rules.unchecked).length; // no "Fish Fry" button for a fish allergy
  const ask = (question: string, options: string[]) => writer.write({ type: "data-asked", data: { question, options: options.filter(safe) } });

  const preview = last?.toolResults.find((r) => r.toolName === "preview_order")?.output as ToolOutput | undefined;
  if (preview && !isErrorOutput(preview)) {
    const { note } = (inputOf("preview_order") ?? {}) as { note?: string };
    if (note?.trim() && !describesOtherFood(note, preview, steps)) say(writer, note.trim());
    return showPreview(writer, preview);
  }

  // "That dish is from another restaurant. Shall I clear your cart?" is a yes or no question, whatever buttons the model gave it.
  const otherShop = steps.some((s) => s.toolResults.some((r) => isErrorOutput(r.output) && r.output.error.code === "CART_HAS_OTHER_RESTAURANT"));
  const asksForNewCart = (question: string) => otherShop && /\?\s*$/.test(question) && /\b(cart|replace|switch|start (over|a new)|clear)\b/i.test(question);
  // Everything the model may truthfully offer: cuisines on sale here, and what the tools just returned.
  const names = [...cuisines, ...namesIn(steps.flatMap((s) => s.toolResults.map((r) => r.output as ToolOutput)))].filter(safe);
  const asked = inputOf("ask_user") as { question?: string; options?: string[] } | undefined;
  if (asked?.question) {
    const options = asked.options ?? [];
    say(writer, asked.question);
    if (asksForNewCart(asked.question)) return ask(asked.question, NEW_CART);
    return ask(asked.question, mustAsk ? options : matchingOptions(asked.question, options, names));
  }

  const text = last?.text.trim();
  if (!text) return say(writer, "I couldn't find a good match for that. Could you try a different dish, price or cuisine?");
  if (asksForYes(text) && !(await viewCart(user)).empty) {
    const bill = await callAndShow(writer, twiggy, rules, stats, "preview_order", {});
    if (!isErrorOutput(bill)) return showPreview(writer, bill);
  }
  if (claimsAdded(text) && (await viewCart(user)).empty) {
    const question = "It isn't in your cart yet, though. Shall I add it?";
    say(writer, question);
    return ask(question, namedIn(text, names));
  }
  if (asksForNewCart(text)) return ask(text, NEW_CART);
  const options = optionsFor(text, names, rules.limit);
  if (options) ask(text, options);
}

/** "Swapped it for 2 Pav Bhaji" above a bill for Pani Puri: a wrong note is worse than none. The bill itself is always right. */
function describesOtherFood(note: string, preview: ToolOutput, steps: Steps): boolean {
  const billed = (preview.items as { name: string }[]).map((i) => withoutSize(i.name));
  const found = steps.flatMap((s) => s.toolResults.flatMap((r) => ((r.output as { restaurants?: { top_dishes?: { name: string }[] }[] }).restaurants ?? []).flatMap((x) => x.top_dishes ?? []))).map((d) => withoutSize(d.name));
  return !namedIn(note, billed).length && namedIn(note, found).length > 0 && !/\b(not?|isn['’]?t|aren['’]?t|unavailable|blocked|allerg\w*)\b/i.test(note);
}

/** Stop as soon as there's a valid preview: the next word belongs to the user. */
const previewReady: StopCondition<ToolSet> = ({ steps }) =>
  !!steps.at(-1)?.toolResults.some((r) => r.toolName === "preview_order" && !isErrorOutput(r.output));

// ---------- the code-only path: previews and orders ----------

/* eslint-disable @typescript-eslint/no-explicit-any */
function showPreview(writer: Writer, p: any) {
  const overLimit = p.over_stated_limit ? ` That's above the ${rupees(p.over_stated_limit)} you mentioned earlier.` : "";
  const items = p.items.map((i: any) => `${i.quantity} × ${i.name} (${rupees(i.line_total)})`).join(", ");
  const budget = p.over_budget && !overLimit ? ` That's over your usual ${rupees(p.budget)} budget.` : "";
  const unchecked: string[] = p.unchecked_allergies ?? [];
  const warning = unchecked.length ? `\n\nPlease note: our menus don't list ${unchecked.join(" or ")}, so I can't check this food for your allergy. Ask the restaurant before you eat it.` : "";
  say(writer, `${items} from ${p.restaurant.name}.\nTotal ${rupees(p.total)}, about ${p.eta_minutes} min, to ${p.address}.${overLimit}${budget}${warning}\n\nShall I place this order? Reply "yes" to confirm.`);
  writer.write({
    type: "data-confirm",
    data: { confirmation_id: p.confirmation_id, total: p.total, stage: "order", requires_high_value_ack: p.requires_high_value_ack, ...(unchecked.length && { unchecked }) },
  });
}

/** "My usual": repeats a past order. Every dish goes through the same checks as a new one, because an allergy can be new. */
async function orderUsual(writer: Writer, twiggy: Twiggy, user: User, which: "most_often" | "last", rules: TurnRules, stats: TurnMetadata) {
  const usual: any = await callAndShow(writer, twiggy, rules, stats, "get_usual", { which });
  const askInstead = async (before: string) => {
    const { question, options } = standardQuestion((await cuisinesFor(user, rules.stated)).offers.map((o) => o.cuisine));
    say(writer, before);
    say(writer, question);
    writer.write({ type: "data-asked", data: { question, options } });
  };
  if (isErrorOutput(usual)) return say(writer, usual.error.message);
  if (!usual.found) return askInstead("You haven't ordered anything yet, so I don't know your usual.");

  const missing: string[] = [];
  let added = 0;
  for (const item of usual.items) {
    const out = item.available
      ? await callAndShow(writer, twiggy, rules, stats, "add_to_cart", { dish_id: item.dish_id, quantity: item.quantity })
      : { error: { code: "UNAVAILABLE", message: item.problem as string } };
    if (isErrorOutput(out)) missing.push(`${item.name} (${out.error.code === "BREAKS_WHAT_USER_SAID" ? "you said to avoid it" : out.error.message})`);
    else added++;
  }
  if (!added) return askInstead(`I can't repeat that order today: ${missing.join(", ")}.`);
  const preview = await callAndShow(writer, twiggy, rules, stats, "preview_order", {});
  if (isErrorOutput(preview)) return say(writer, preview.error.message);
  const what = which === "last" ? "Same as last time." : usual.times > 1 ? `Your usual. You've ordered this ${usual.times} times.` : "You've ordered once so far, so here is that order again.";
  say(writer, missing.length ? `${what} I left out ${missing.join(", ")}.` : what);
  showPreview(writer, preview);
}

function askHighValue(writer: Writer, confirm: ConfirmRequest) {
  say(writer, `Just checking, because this is above ${rupees(HIGH_VALUE_THRESHOLD)}: the total is ${rupees(confirm.total)}. Reply "yes" once more to place it.`);
  writer.write({ type: "data-confirm", data: { ...confirm, stage: "high_value" } });
}

async function place(writer: Writer, twiggy: Twiggy, history: GenieMessage[], confirm: ConfirmRequest, rules: TurnRules, stats: TurnMetadata) {
  const order: any = await callAndShow(writer, twiggy, rules, stats, "place_order", {
    confirmation_id: confirm.confirmation_id,
    high_value_ack: confirm.stage === "high_value", // true only after the second yes
  });
  if (!isErrorOutput(order)) {
    updatePanels(writer, { cart: await twiggy.call("view_cart") });
    say(writer, `Order placed. ${order.restaurant.name}, ${rupees(order.total)}, arriving in about ${order.eta_minutes} min. Ask me "where's my order?" any time.`);
    const [next] = stillToOrder(history, order.items.map((i: any) => i.name));
    if (next) {
      const question = `Next, your ${next.name}: ${rupees(next.price)} from ${next.restaurant}, as its own order. Shall I add it?`;
      say(writer, question);
      writer.write({ type: "data-asked", data: { question, options: [`${NEXT_YES}${next.name}`, "No, that's all"], next } });
    }
    return;
  }
  if (order.error.code === "CONFIRMATION_USED") {
    say(writer, "That order is already placed. Ask me \"where's my order?\" to see its status.");
    return;
  }
  // Expired, or the cart changed in another tab: show the current truth and ask again.
  if (order.error.code === "CONFIRMATION_EXPIRED" || order.error.code === "CART_CHANGED") {
    const fresh = await callAndShow(writer, twiggy, rules, stats, "preview_order", {});
    if (!isErrorOutput(fresh)) {
      say(writer, order.error.code === "CART_CHANGED" ? "Your cart changed since that preview, so here it is again." : "That preview expired, so here's a fresh one.");
      showPreview(writer, fresh);
      return;
    }
    say(writer, `I couldn't place it: ${fresh.error.message}.`);
    return;
  }
  say(writer, `I couldn't place it: ${order.error.message}`);
}

/** Call a tool from code and show it in the same visible trace as the model's calls. */
async function callAndShow(writer: Writer, twiggy: Twiggy, rules: TurnRules, stats: TurnMetadata, toolName: string, args: Record<string, unknown>) {
  const toolCallId = generateId();
  writer.write({ type: "tool-input-available", toolCallId, toolName, input: args, dynamic: true });
  stats.tool_calls = (stats.tool_calls ?? 0) + 1;
  const output = await twiggy.callWithRules(toolName, args, rules);
  writer.write({ type: "tool-output-available", toolCallId, output, dynamic: true });
  updatePanels(writer, output);
  return output;
}

/** Any tool result that carries a cart or an order also refreshes the side panel. */
function updatePanels(writer: Writer, out: ToolOutput) {
  const cart = out.cart as CartView | undefined;
  if (cart?.items) writer.write({ type: "data-cart", data: cart, transient: true });
  if (typeof out.order_id === "string") writer.write({ type: "data-order", data: out as unknown as OrderView, transient: true });
}

function say(writer: Writer, text: string) {
  const id = generateId();
  writer.write({ type: "text-start", id });
  writer.write({ type: "text-delta", id, delta: text });
  writer.write({ type: "text-end", id });
}
