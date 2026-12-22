// The two decisions the LLM is NOT allowed to make by itself:
//   1. may this order be placed?   2. may (or must) we ask a question instead of acting?
// Pure functions over the saved conversation, so every rule is unit-tested.
import type { UIMessage } from "ai";
import { isBareReference, isVague, isYes, statedLimit, wantsCancel } from "./intent";

/** Written by our code (never by the model) when it asks "shall I place this order?". */
export type ConfirmRequest = {
  confirmation_id: string;
  total: number;
  /** "order" = the normal yes. "high_value" = the second yes, for totals above ₹2,000. */
  stage: "order" | "high_value";
  requires_high_value_ack: boolean;
};
export type TurnMetadata = {
  model?: string;
  steps?: number;
  tool_calls?: number;
  input_tokens?: number;
  output_tokens?: number;
  latency_ms?: number;
};
export type GenieMessage = UIMessage<TurnMetadata, { confirm: ConfirmRequest; asked: { question: string } }>;

export const textOf = (m: GenieMessage) => m.parts.flatMap((p) => (p.type === "text" ? [p.text] : [])).join(" ");

/** `history` is everything BEFORE the user's new message. */
function lastAssistant(history: GenieMessage[]) {
  const last = history.at(-1);
  return last?.role === "assistant" ? last : undefined;
}

export type Decision =
  | { kind: "place"; confirm: ConfirmRequest }
  | { kind: "reconfirm_amount"; confirm: ConfirmRequest }
  | { kind: "agent"; mustAsk: boolean; mayAsk: boolean; mayCancel: boolean; limit: number | null };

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

  // At most one clarifying question in a row: after an answer, however vague, we act.
  const justAsked = !!previous?.parts.some((p) => p.type === "data-asked");
  const nothingToGoOn = (isVague(text) && cartEmpty) || (isBareReference(text) && cartEmpty && history.length === 0);
  return {
    kind: "agent",
    mustAsk: nothingToGoOn && !justAsked,
    mayAsk: !justAsked,
    mayCancel: wantsCancel(text),
    limit: currentLimit(history, text),
  };
}

/** The latest total limit the user stated since their last placed order. */
export function currentLimit(history: GenieMessage[], text: string): number | null {
  const now = statedLimit(text);
  if (now !== undefined) return now;
  for (const m of [...history].reverse()) {
    if (m.parts.some((p) => p.type === "dynamic-tool" && p.toolName === "place_order" && p.state === "output-available" && !isErrorOutput(p.output))) return null;
    if (m.role !== "user") continue;
    const limit = statedLimit(textOf(m));
    if (limit !== undefined) return limit;
  }
  return null;
}

export const isErrorOutput = (o: unknown): o is { error: { code: string; message: string } } =>
  typeof o === "object" && o !== null && "error" in o;
