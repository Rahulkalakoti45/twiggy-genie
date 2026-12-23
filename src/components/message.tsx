"use client";

import type { GenieData, GenieMessage } from "@/lib/genie/gate";
import { rupees } from "./api";
import { DishArt } from "./dish-art";
import { flyToPlate } from "./moments";
import { allergenLabel, DIET_LABEL } from "./profile-fields";
import { VegMark } from "./side-panel";
import type { Diet } from "@/lib/validation";

type Part = GenieMessage["parts"][number];
type ToolPart = Extract<Part, { type: "dynamic-tool" }>;

export type MessageActions = {
  send: (text: string) => void;
  edit: () => void;
  saveNoted: (noted: GenieData["noted"]) => void;
  /** Put this dish on the plate instead of what is there. */
  choose: (dishId: string) => void;
  cartCount: number;
  /** True if the saved profile already covers this. */
  isSaved: (noted: GenieData["noted"]) => boolean;
};

/** `live` = this is the last message and Genie is waiting for the user, so its buttons work. */
export function Message({ message, live, actions }: { message: GenieMessage; live: boolean; actions: MessageActions }) {
  if (message.role === "user") {
    return <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-white/15 px-4 py-2.5 whitespace-pre-wrap ">{message.parts.map((p) => (p.type === "text" ? p.text : "")).join("")}</p>;
  }
  const { metadata: m } = message;
  return (
    <div className="space-y-2.5 sm:max-w-[95%]">
      {message.parts.map((part, i) => {
        // The drawn bill replaces the plain-text bill that the server writes for API users.
        const next = message.parts[i + 1];
        if (part.type === "text" && next?.type === "data-confirm" && next.data.stage === "order") {
          const bill = lastOutput(message, "preview_order");
          if (bill) return <Bill key={i} bill={bill} />;
        }
        if (part.type === "text" && lastOutput(message, "place_order")) return <p key={i} className="rise font-display text-3xl leading-tight font-bold text-balance">{part.text}</p>;
        return <PartView key={i} part={part} live={live} actions={actions} />;
      })}
      {live && <OtherDishes message={message} actions={actions} />}
      {m?.latency_ms !== undefined && (
        <p className="text-xs text-white/70">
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
          <button onClick={() => actions.send("yes")} className="btn btn-main px-3.5 py-3.5 sm:px-6 sm:text-lg">
            {part.data.stage === "high_value" ? `Yes, pay ${rupees(part.data.total)}` : "Yes, place this order"}
          </button>
          <button onClick={actions.edit} className="btn btn-quiet px-2.5 py-3.5 sm:px-4 sm:text-lg">Change something</button>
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
    <p className="w-fit rounded-lg bg-white/15 px-3 py-2 text-sm">
      <strong className="font-semibold">For this chat: {what}.</strong>{" "}
      {actions.isSaved(noted) ? "Saved to your profile." : (
        <button onClick={() => actions.saveNoted(noted)} className="font-semibold text-marigold underline underline-offset-2">Always do this</button>
      )}
    </p>
  );
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/** The newest successful result of one tool in this message. */
function lastOutput(message: GenieMessage, tool: string): any {
  const part = message.parts.findLast((p) => p.type === "dynamic-tool" && p.toolName === tool && p.state === "output-available" && !(p.output as any)?.error);
  return part && (part as Extract<ToolPart, { state: "output-available" }>).output;
}

export function Bill({ bill }: { bill: any }) {
  return (
    <section aria-label="Your bill" className="bill rise max-w-md bg-card px-5 pt-5 text-ink">
      <div className="flex items-baseline justify-between gap-4">
        <h3 className="font-display text-2xl font-bold">{bill.restaurant.name}</h3>
        <p className="shrink-0 font-semibold">{bill.eta_minutes} min</p>
      </div>
      <p className="text-sm text-muted">To {bill.address}</p>
      <ul className="mt-3 space-y-1">
        {bill.items.map((i: any) => (
          <li key={i.dish_id} className="flex items-center gap-3">
            <DishArt name={i.name} className="size-14 shrink-0" />
            <span className="min-w-0 flex-1 leading-snug font-medium">{i.quantity} × {i.name}</span>
            <span className="tabular-nums">{rupees(i.line_total)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 flex items-baseline justify-between border-t border-dashed border-ink/40 pt-3">
        <span className="font-semibold">Total, delivery free</span>
        <strong className="font-display text-3xl tabular-nums">{rupees(bill.total)}</strong>
      </p>
      {bill.over_stated_limit ? <p className="mt-1 text-sm font-semibold text-chilli">Above the {rupees(bill.over_stated_limit)} you mentioned</p>
        : bill.over_budget && <p className="mt-1 text-sm font-semibold text-chilli">Over your usual {rupees(bill.budget)} budget</p>}
    </section>
  );
}

/** What else the search found. Choosing one is a plain API call plus a new bill, so it needs no AI. */
function OtherDishes({ message, actions }: { message: GenieMessage; actions: MessageActions }) {
  const found = lastOutput(message, "search_restaurants");
  const billed: any[] = lastOutput(message, "preview_order")?.items ?? [];
  const picked = new Set<string>(billed.map((i) => i.dish_id));
  // After a dosa, show other dosas first: dishes that share a word with what is on the bill.
  const words = billed.flatMap((i) => i.name.replace(/\(.*/, "").toLowerCase().match(/\p{L}{4,}/gu) ?? []);
  const alike = (d: any) => words.filter((w) => d.name.toLowerCase().includes(w)).length;
  // One dish per restaurant first, so the row isn't four sizes of the same thing.
  const dishes = [0, 1].flatMap((n) => (found?.restaurants ?? []).flatMap((r: any) => (r.top_dishes[n] ? [{ ...r.top_dishes[n], restaurant: r.name }] : [])))
    .filter((d: any) => !picked.has(d.id)).sort((a: any, b: any) => alike(b) - alike(a)).slice(0, 8);
  if (!dishes.length || actions.cartCount > 1) return null; // with several dishes on the plate, "instead" is unclear
  return (
    <section aria-label="Other dishes" className="pt-3">
      <h3 className="mb-2 font-semibold">{picked.size ? "Or one of these instead" : "On the menu"}</h3>
      <ul className="-mx-4 flex snap-x scroll-px-4 gap-2.5 sm:scroll-px-0 overflow-x-auto px-4 pb-3 sm:mx-0 sm:px-0">
        {dishes.map((d: any, i: number) => (
          <li key={d.id} className="rise w-40 shrink-0 snap-start" style={{ animationDelay: `${i * 45}ms` }}>
            <button onClick={(e) => { flyToPlate(e.currentTarget.querySelector("svg")); actions.choose(d.id); }} className="group flex h-full w-full flex-col rounded-2xl bg-card p-3 text-left text-ink transition-colors hover:bg-marigold">
              <DishArt name={d.name} className="mx-auto w-28 transition-transform duration-300 group-hover:rotate-12" />
              <span className="mt-2 flex gap-1.5 leading-tight font-semibold"><VegMark type={d.veg_type} />{d.name}</span>
              <span className="mt-1 text-sm text-muted group-hover:text-ink">{d.restaurant}</span>
              <span className="mt-auto flex justify-between pt-2 text-sm font-semibold tabular-nums"><span>{rupees(d.price)}</span><span>{d.eta_minutes} min</span></span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---------- the visible tool trace ----------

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
      <summary className="flex cursor-pointer list-none items-baseline gap-2 rounded text-white/80 hover:text-white [&::-webkit-details-marker]:hidden">
        <span aria-hidden className={`size-2 shrink-0 self-center rounded-full ${failure ? "bg-chilli" : running ? "animate-pulse bg-marigold" : "bg-mint"}`} />
        <span>{failure ? stopped : describe(part.toolName, input, output)}</span>
        <code className="hidden shrink-0 font-mono text-xs opacity-70 sm:inline">{part.toolName}</code>
      </summary>
      <pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-ink p-3 font-mono text-xs leading-relaxed text-white">
        {`input  ${JSON.stringify(input, null, 2)}\n\noutput ${JSON.stringify(output ?? failure ?? "…", null, 2)}`}
      </pre>
    </details>
  );
}
