"use client";

// What Genie did, as a line of steps, and what it kept away from the user.
// Every step is a real MCP tool call: choosing one shows its raw input and output.

import { useState } from "react";
import type { GenieMessage } from "@/lib/genie/gate";
import { rupees } from "./api";
import { allergenLabel, DIET_LABEL } from "./profile-fields";
import type { Diet } from "@/lib/validation";

type ToolPart = Extract<GenieMessage["parts"][number], { type: "dynamic-tool" }>;

/* eslint-disable @typescript-eslint/no-explicit-any */
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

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
    case "get_usual": return out?.found ? `Found your ${input.which === "last" ? "last" : "usual"} order` : "Looked for past orders";
    case "group_order": return input.action === "open" ? "Opened a group order" : input.action === "close" ? "Closed the group order" : "Checked the group order";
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

function readStep(part: ToolPart) {
  const output = part.state === "output-available" ? (part.output as any) : undefined;
  const failure: string | undefined = output?.error?.message ?? (part.state === "output-error" ? part.errorText : undefined);
  const input = (part.input ?? {}) as any;
  return {
    label: failure ? (STOPPED[output?.error?.code] ?? failure) : describe(part.toolName, input, output),
    state: failure ? "stopped" : output === undefined ? "running" : "done",
    raw: `input  ${JSON.stringify(input, null, 2)}\n\noutput ${JSON.stringify(output ?? failure ?? "…", null, 2)}`,
  } as const;
}

const DOT = { stopped: "bg-chilli", running: "animate-pulse bg-haldi", done: "bg-wine" };

export function Steps({ parts }: { parts: ToolPart[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const shown = parts.find((p) => p.toolCallId === open);
  return (
    <div>
      <ol aria-label="What Genie did" className="flex flex-col sm:flex-row sm:flex-wrap sm:gap-y-2">
        {parts.map((part, i) => {
          const { label, state } = readStep(part);
          return (
            <li key={part.toolCallId} className="rise relative flex items-start pb-3 last:pb-0 sm:items-center sm:pb-0">
              {/* The line to the next step: down on phones, sideways on wide screens. */}
              {i < parts.length - 1 && <span aria-hidden className="absolute top-6 -bottom-0.5 left-[9px] w-0.5 bg-line sm:hidden" />}
              <button onClick={() => setOpen(open === part.toolCallId ? null : part.toolCallId)} aria-expanded={open === part.toolCallId} title={part.toolName}
                className="group flex items-start gap-2.5 rounded text-left font-medium text-ink sm:items-center">
                <span aria-hidden className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full sm:mt-0 ${DOT[state]}`}>
                  {state === "done" && <svg viewBox="0 0 12 12" className="size-3"><path d="M2.5 6.3 5 8.8 9.6 3.6" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>}
                  {state === "stopped" && <svg viewBox="0 0 12 12" className="size-3"><path d="M3.5 3.5 8.5 8.5M8.5 3.5 3.5 8.5" stroke="#fff" strokeWidth="2" strokeLinecap="round" /></svg>}
                </span>
                <span className="group-hover:underline group-hover:underline-offset-4">{label}</span>
              </button>
              {i < parts.length - 1 && <span aria-hidden className="mx-3 hidden h-0.5 w-6 bg-line sm:block" />}
            </li>
          );
        })}
      </ol>
      {shown && (
        <figure className="mt-3 overflow-hidden rounded-xl bg-ink text-white">
          <figcaption className="border-b border-white/15 px-3 py-2 font-mono text-xs">{shown.toolName}</figcaption>
          <pre className="max-h-64 overflow-auto p-3 font-mono text-xs leading-relaxed">{readStep(shown).raw}</pre>
        </figure>
      )}
    </div>
  );
}

const list = new Intl.ListFormat("en", { type: "conjunction" });

/** The guardrails work silently on the server. This says what they did: "Kept away 13 with peanut and 24 not vegetarian". */
export function KeptAway({ parts }: { parts: ToolPart[] }) {
  // Several searches in one turn mostly hide the same dishes, so show the largest one instead of adding them up.
  const searches = parts.map((p) => (p.state === "output-available" ? (p.output as any) : null)).filter((o) => o?.excluded_dishes_for_your_profile > 0 && o.excluded_because);
  const most = searches.sort((a, b) => b.excluded_dishes_for_your_profile - a.excluded_dishes_for_your_profile)[0];
  if (!most) return null;
  const { diet, ...allergens } = most.excluded_because as Record<string, number>;
  const why = Object.entries(allergens).sort((a, b) => b[1] - a[1]).map(([a, n]) => `${n} with ${allergenLabel(a)}`);
  if (diet) why.push(`${diet} not ${DIET_LABEL[most.filters_applied.diet as Diet]?.replace(/^[VE]/, (c) => c.toLowerCase()) ?? "in your diet"}`);
  return (
    <p className="rise flex w-fit items-center gap-3 rounded-xl border border-line bg-card py-2.5 pr-4 pl-3">
      <svg viewBox="0 0 24 28" aria-hidden className="w-6 shrink-0"><path d="M12 1 23 5V13C23 20 18.5 25 12 27.5 5.5 25 1 20 1 13V5Z" fill="#7c0f24" /><path d="m7 14 3.6 3.6L17.2 10.6" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      <span><strong className="font-semibold">{plural(most.excluded_dishes_for_your_profile, "dish", "dishes")} kept away from you:</strong> {list.format(why)}</span>
    </p>
  );
}
