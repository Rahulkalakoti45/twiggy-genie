"use client";

import type { GenieData, GenieMessage } from "@/lib/genie/gate";
import { rupees } from "./api";
import { allergenLabel, DIET_LABEL } from "./profile-fields";
import type { Diet } from "@/lib/validation";

type Part = GenieMessage["parts"][number];
type ToolPart = Extract<Part, { type: "dynamic-tool" }>;

export type MessageActions = {
  send: (text: string) => void;
  edit: () => void;
  saveNoted: (noted: GenieData["noted"]) => void;
  /** True if the saved profile already covers this. */
  isSaved: (noted: GenieData["noted"]) => boolean;
};

/** `live` = this is the last message and Genie is waiting for the user, so its buttons work. */
export function Message({ message, live, actions }: { message: GenieMessage; live: boolean; actions: MessageActions }) {
  if (message.role === "user") {
    return <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-leaf px-4 py-2.5 whitespace-pre-wrap text-white">{message.parts.map((p) => (p.type === "text" ? p.text : "")).join("")}</p>;
  }
  const { metadata: m } = message;
  return (
    <div className="max-w-[95%] space-y-2.5">
      {message.parts.map((part, i) => <PartView key={i} part={part} live={live} actions={actions} />)}
      {m?.latency_ms !== undefined && (
        <p className="text-xs text-muted">
          {(m.latency_ms / 1000).toFixed(1)} s, {m.tool_calls} tool {m.tool_calls === 1 ? "call" : "calls"}, {m.model ?? "no AI model used"}
        </p>
      )}
    </div>
  );
}

function PartView({ part, live, actions }: { part: Part; live: boolean; actions: MessageActions }) {
  switch (part.type) {
    case "text":
      return part.text.trim() ? <p className="text-[1.0625rem] leading-relaxed whitespace-pre-wrap">{part.text}</p> : null;
    case "dynamic-tool":
      return part.toolName === "ask_user" ? null : <ToolCall part={part} />;
    case "data-noted":
      return <Noted noted={part.data} actions={actions} />;
    case "data-asked":
      if (!live || !part.data.options?.length) return null;
      return (
        <div className="flex flex-wrap gap-2">
          {part.data.options.map((o) => <button key={o} onClick={() => actions.send(o)} className="btn btn-quiet py-1.5">{o}</button>)}
        </div>
      );
    case "data-confirm":
      if (!live) return null;
      return (
        <div className="flex flex-wrap gap-2 pt-1">
          <button onClick={() => actions.send("yes")} className="btn btn-main">
            {part.data.stage === "high_value" ? `Yes, pay ${rupees(part.data.total)}` : "Yes, place this order"}
          </button>
          <button onClick={actions.edit} className="btn btn-quiet">Change something</button>
        </div>
      );
    default:
      return null;
  }
}

function Noted({ noted, actions }: { noted: GenieData["noted"]; actions: MessageActions }) {
  const what = [
    noted.allergens.length ? `no ${noted.allergens.map(allergenLabel).join(" or ")}` : "",
    noted.diet ? `only ${DIET_LABEL[noted.diet as Diet].toLowerCase()} food` : "",
  ].filter(Boolean).join(", ");
  return (
    <p className="w-fit rounded-lg bg-mint px-3 py-2 text-sm">
      <strong className="font-semibold">For this chat: {what}.</strong>{" "}
      {actions.isSaved(noted) ? "Saved to your profile." : (
        <button onClick={() => actions.saveNoted(noted)} className="font-semibold text-leaf underline underline-offset-2">Always do this</button>
      )}
    </p>
  );
}

// ---------- the visible tool trace ----------

/* eslint-disable @typescript-eslint/no-explicit-any */
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function searchSummary(input: any) {
  const bits = [
    input.query && `“${input.query}”`, input.cuisine, input.min_spice >= 3 && "spicy", input.max_spice <= 2 && "mild",
    input.max_price && `up to ${rupees(input.max_price)}`, input.max_eta_minutes && `within ${input.max_eta_minutes} min`,
  ].filter(Boolean);
  return bits.join(", ") || "everything nearby";
}

/** One plain sentence per tool call. The raw input and output are one click away. */
function describe(tool: string, input: any, out: any): string {
  switch (tool) {
    case "search_restaurants": return `Searched ${searchSummary(input)}${out ? `: ${plural(out.count, "restaurant")}` : ""}`;
    case "get_menu": return out ? `Read the menu of ${out.restaurant.name}` : "Reading a menu";
    case "add_to_cart": return out ? `Added ${out.added.name} to the cart` : "Adding to the cart";
    case "update_cart_item": return input.quantity === 0 ? "Removed a dish from the cart" : `Changed a quantity to ${input.quantity}`;
    case "clear_cart": return "Emptied the cart";
    case "view_cart": return "Checked the cart";
    case "preview_order": return out ? `Prepared the bill: ${rupees(out.total)}` : "Preparing the bill";
    case "place_order": return "Placed the order";
    case "track_order": return "Checked the order status";
    case "cancel_order": return "Cancelled the order";
    case "list_orders": return "Looked at past orders";
    case "get_profile": return "Checked your profile";
    default: return tool;
  }
}

/** Error messages are written for the AI ("call preview_order again"). These are for people. */
const STOPPED: Record<string, string> = {
  CART_CHANGED: "The cart changed after that bill",
  CONFIRMATION_EXPIRED: "That bill was too old to use",
  OVER_STATED_LIMIT: "Over your price limit, looking again",
  BREAKS_WHAT_USER_SAID: "Kept out a dish you said to avoid",
  CART_HAS_OTHER_RESTAURANT: "The cart already has food from another restaurant",
  INVALID_TOOL_INPUT: "That step didn't work, trying another way",
};

function ToolCall({ part }: { part: ToolPart }) {
  const output = part.state === "output-available" ? (part.output as any) : undefined;
  const failure: string | undefined = output?.error?.message ?? (part.state === "output-error" ? part.errorText : undefined);
  const stopped = failure && (STOPPED[output?.error?.code] ?? failure);
  const running = output === undefined && !failure;
  const input = (part.input ?? {}) as any;
  return (
    <details className="group w-fit max-w-full text-sm">
      <summary className="flex cursor-pointer list-none items-baseline gap-2 rounded text-muted hover:text-ink [&::-webkit-details-marker]:hidden">
        <span aria-hidden className={`size-2 shrink-0 self-center rounded-full ${failure ? "bg-chilli" : running ? "animate-pulse bg-marigold" : "bg-leaf"}`} />
        <span>{failure ? stopped : describe(part.toolName, input, output)}</span>
        <code className="hidden shrink-0 font-mono text-xs opacity-70 sm:inline">{part.toolName}</code>
      </summary>
      <pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-ink p-3 font-mono text-xs leading-relaxed text-white">
        {`input  ${JSON.stringify(input, null, 2)}\n\noutput ${JSON.stringify(output ?? failure ?? "…", null, 2)}`}
      </pre>
    </details>
  );
}
