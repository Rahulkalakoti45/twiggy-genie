// The two decisions the LLM is NOT allowed to make by itself:
//   1. may this order be placed?   2. may (or must) we ask a question instead of acting?
// Pure functions over the saved conversation, so every rule is unit-tested.
import type { UIMessage } from "ai";
import type { viewCart } from "../commerce/cart";
import { combineProfiles, STRICTNESS, type Profile } from "../commerce/guardrails";
import type { getOrder } from "../commerce/orders";
import type { Diet } from "../validation";
import { agrees, isBareReference, isNo, isVague, isYes, saysOrder, statedAllergens, statedDiet, statedLimit, statedPortions, unlistedAllergies, wantsBill, wantsCancel, wantsUsual } from "./intent";
import { mentionsMoreThan, withoutSize } from "./options";

/** Written by our code (never by the model) when it asks "shall I place this order?". */
export type ConfirmRequest = {
  confirmation_id: string;
  total: number;
  /** "order" = the normal yes. "high_value" = the second yes, for totals above ₹2,000. */
  stage: "order" | "high_value";
  requires_high_value_ack: boolean;
  /** Allergies of the user that the menu has no data for. */
  unchecked?: string[];
};
export type TurnMetadata = {
  model?: string;
  steps?: number;
  tool_calls?: number;
  input_tokens?: number;
  output_tokens?: number;
  latency_ms?: number;
};
export type CartView = Awaited<ReturnType<typeof viewCart>>;
export type OrderView = Awaited<ReturnType<typeof getOrder>>;
export type NextDish = { dish_id: string; name: string; price: number; restaurant: string };
export type GenieData = {
  confirm: ConfirmRequest;
  /** `next` = the dish this question is about, when code asked it. A yes then needs no LLM. */
  asked: { question: string; options?: string[]; next?: NextDish };
  /** New allergies or diet from this message that the saved profile doesn't have. */
  noted: { allergens: string[]; diet: Diet | null };
  /** Live updates for the side panel. Streamed to the browser, never saved. */
  cart: CartView;
  order: OrderView;
};
export type GenieMessage = UIMessage<TurnMetadata, GenieData>;

export const textOf = (m: GenieMessage) => m.parts.flatMap((p) => (p.type === "text" ? [p.text] : [])).join(" ");

/** `history` is everything BEFORE the user's new message. */
function lastAssistant(history: GenieMessage[]) {
  const last = history.at(-1);
  return last?.role === "assistant" ? last : undefined;
}

export type Decision =
  | { kind: "place"; confirm: ConfirmRequest }
  | { kind: "reconfirm_amount"; confirm: ConfirmRequest }
  | { kind: "bill" }
  | { kind: "declined" }
  | { kind: "keep" }
  | { kind: "next"; dish: NextDish }
  | { kind: "enough" }
  | { kind: "usual"; which: "most_often" | "last"; limit: number | null }
  | { kind: "agent"; mustAsk: boolean; mayAsk: boolean; mayCancel: boolean; limit: number | null; limitIsFirm: boolean };

/**
 * A "yes" only counts as a reply to the confirmation question in the message directly
 * before it. A yes to any other question ("want raita with that?") never places an order.
 */
export function decide(history: GenieMessage[], text: string, cartEmpty: boolean): Decision {
  const previous = lastAssistant(history);
  const confirm = previous?.parts.findLast((p) => p.type === "data-confirm")?.data;
  if (confirm && isYes(text)) {
    return confirm.requires_high_value_ack && confirm.stage === "order"
      ? { kind: "reconfirm_amount", confirm }
      : { kind: "place", confirm };
  }

  // "Cancel it" to a bill: nothing was ordered, so there is nothing for the LLM to cancel.
  if (confirm && isNo(text)) return { kind: "declined" };

  // "Next, your Gulab Jamun. Shall I add it?" "Yes": the second of two dishes that needed separate orders.
  const next = previous?.parts.findLast((p) => p.type === "data-asked")?.data.next;
  if (next && cartEmpty && (agrees(text) || text.startsWith(NEXT_YES))) return { kind: "next", dish: next };
  if (next && (isNo(text) || /\bthat.?s (all|it)\b/i.test(text))) return { kind: "enough" };

  // The model sometimes writes 'reply "yes"' itself, without a bill. That yes must not order anything,
  // but it shouldn't be lost either: show the real bill with our own question.
  const toldToSayYes = isYes(text) && !!previous && /\b(reply|say|type)\W+yes\b/i.test(textOf(previous));
  // "Order it" with no bill in front of them: show the bill, so the next yes can count.
  if ((wantsBill(text) || toldToSayYes || saysOrder(text)) && !cartEmpty) return { kind: "bill" };

  // At most one clarifying question in a row: after an answer, however vague, we act.
  const justAsked = !!previous?.parts.some((p) => p.type === "data-asked");
  const nothingToGoOn = (isVague(text) && cartEmpty) || (isBareReference(text) && cartEmpty && history.length === 0);
  const limit = currentLimit(history, text);
  // "Add a dessert too?" "No": the cart stays exactly as it is. A small model once took this no as a reason to swap the food.
  const aboutPrice = limit !== null && !!previous && mentionsMoreThan(textOf(previous), limit);
  if (justAsked && !cartEmpty && !aboutPrice && isNo(text) && !wantsCancel(text)) return { kind: "keep" };
  // Only with an empty cart: otherwise "the usual" could throw away food they already picked.
  const which = cartEmpty ? wantsUsual(text) : null;
  if (which) return { kind: "usual", which, limit };
  // "It's ₹184, over your ₹150. Go ahead?" "Yes": that settles it. The bill still points out the total.
  const agreedToGoOver = aboutPrice && agrees(text);
  return {
    kind: "agent",
    mustAsk: nothingToGoOn && !justAsked,
    mayAsk: !justAsked,
    mayCancel: wantsCancel(text),
    limit,
    // "under 300", then "make it two": the newer request wins, so warn about 300 instead of refusing.
    limitIsFirm: !isBareReference(text) && !agreedToGoOver,
  };
}

/** How the button for the next dish starts. */
export const NEXT_YES = "Yes, add ";

/** A request for several dishes that no single restaurant has: what is still to order after the orders placed since. */
export function stillToOrder(history: GenieMessage[], justOrdered: string[]): NextDish[] {
  const ordered = [...justOrdered];
  for (const m of [...history].reverse()) {
    for (const p of [...m.parts].reverse()) {
      if (p.type !== "dynamic-tool" || p.state !== "output-available" || isErrorOutput(p.output)) continue;
      const out = p.output as { items?: { name: string }[]; separate_orders?: Partial<NextDish>[] };
      if (p.toolName === "place_order") ordered.push(...(out.items ?? []).map((i) => i.name));
      if (p.toolName !== "search_restaurants" || !out.separate_orders) continue;
      const done = new Set(ordered.map(withoutSize));
      const open = out.separate_orders.filter((d): d is NextDish => !!d.dish_id && !!d.name && !done.has(withoutSize(d.name)));
      return open.length < out.separate_orders.filter((d) => d.dish_id).length ? open : []; // none of them ordered: the user moved on
    }
  }
  return [];
}

const isPlacedOrder = (m: GenieMessage) =>
  m.parts.some((p) => p.type === "dynamic-tool" && p.toolName === "place_order" && p.state === "output-available" && !isErrorOutput(p.output));

/** The latest value `read` finds in the user's messages since their last placed order. undefined = nothing said. */
function latest<T>(history: GenieMessage[], text: string, read: (text: string) => T | undefined): T | undefined {
  const now = read(text);
  if (now !== undefined) return now;
  for (const m of [...history].reverse()) {
    if (isPlacedOrder(m)) return undefined;
    if (m.role !== "user") continue;
    const said = read(textOf(m));
    if (said !== undefined) return said;
  }
  return undefined;
}

/** The latest total limit the user stated since their last placed order. */
const currentLimit = (history: GenieMessage[], text: string): number | null => latest(history, text, statedLimit) ?? null;

/** How many portions they asked for. It outlives a change of dish: "10 biryanis" → "we have no biryani" → "paneer then". */
export const currentPortions = (history: GenieMessage[], text: string): number | null =>
  latest(history, text, (t) => statedPortions(t) ?? undefined) ?? null;

/**
 * Allergies and diet the user mentioned anywhere in this chat, on top of the saved profile.
 * Mentions only ever make the rules stricter; loosening them needs a profile change.
 */
export function statedProfile(history: GenieMessage[], text: string): Profile {
  const said = [...history.filter((m) => m.role === "user").map(textOf), text];
  return combineProfiles(said.map((t) => ({ diet: statedDiet(t) ?? "nonveg", allergens: statedAllergens(t) })));
}

/** Allergies from this chat that the menu has no data for, so nobody can check them. */
export const uncheckedAllergies = (history: GenieMessage[], text: string): string[] =>
  [...new Set([...history.filter((m) => m.role === "user").map(textOf), text].flatMap(unlistedAllergies))];

/** What this message adds that neither the saved profile nor the earlier chat had. */
export function newlyStated(saved: Profile, history: GenieMessage[], text: string): GenieData["noted"] | null {
  const before = statedProfile(history, "");
  const now = statedProfile([], text);
  const allergens = now.allergens.filter((a) => !saved.allergens.includes(a) && !before.allergens.includes(a));
  const stricter = (d: Diet) => STRICTNESS.indexOf(now.diet) > STRICTNESS.indexOf(d);
  const diet = stricter(saved.diet) && stricter(before.diet) ? now.diet : null;
  return allergens.length || diet ? { allergens, diet } : null;
}

export const isErrorOutput = (o: unknown): o is { error: { code: string; message: string } } =>
  typeof o === "object" && o !== null && "error" in o;
