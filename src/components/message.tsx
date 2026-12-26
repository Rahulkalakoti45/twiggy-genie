"use client";

import type { GenieData, GenieMessage } from "@/lib/genie/gate";
import { Choices, hasPictures } from "./choices";
import { DishCard, DishPhotos } from "./dish-photo";
import { ShareLink } from "./group";
import { flyToPlate } from "./moments";
import { allergenLabel, DIET_LABEL } from "./profile-fields";
import { VegMark } from "./icons";
import { KeptAway, Steps } from "./steps";
import type { Diet } from "@/lib/validation";
import { rupees } from "@/lib/money";

/** Some models write **bold**. The chat shows plain text. */
const withoutStars = (text: string) => text.replace(/\*\*(.+?)\*\*/g, "$1");

type Part = GenieMessage["parts"][number];
type ToolPart = Extract<Part, { type: "dynamic-tool" }>;

export type MessageActions = {
  send: (text: string) => void;
  edit: () => void;
  saveNoted: (noted: GenieData["noted"]) => void;
  /** Put this dish on the plate instead of what is there. */
  choose: (dishId: string) => void;
  /** False with several dishes on the plate ("instead" of which?) or friends' dishes that a swap could throw away. */
  canSwap: boolean;
  /** True if the saved profile already covers this. */
  isSaved: (noted: GenieData["noted"]) => boolean;
};

/** `live` = this is the last message and Genie is waiting for the user, so its buttons work. */
export function Message({ message, live, actions }: { message: GenieMessage; live: boolean; actions: MessageActions }) {
  if (message.role === "user") {
    return <p className="ml-auto w-fit max-w-[85%] rounded-3xl rounded-br-md bg-accent px-5 py-3 text-[1.17rem] font-bold text-white whitespace-pre-wrap">{message.parts.map((p) => (p.type === "text" ? p.text : "")).join("")}</p>;
  }
  const { metadata: m } = message;
  const tools = message.parts.filter((p) => p.type === "dynamic-tool").filter((p) => p.toolName !== "ask_user");
  const bill = lastOutput(message, "preview_order");
  const groupLink: string | undefined = lastOutput(message, "group_order")?.link;
  const asked = message.parts.findLast((p) => p.type === "data-asked")?.data;
  return (
    <div className="space-y-4">
      {tools.length > 0 && <Steps parts={tools} />}
      <KeptAway parts={tools} />
      {message.parts.map((part, i) => {
        // The bill card replaces the plain-text bill that the server writes for API users.
        const next = message.parts[i + 1];
        if (part.type === "text" && next?.type === "data-confirm" && next.data.stage === "order") {
          if (bill) return <Bill key={i} bill={bill}>{live && <Confirm confirm={next.data} actions={actions} />}</Bill>;
        }
        if (part.type === "data-confirm" && part.data.stage === "order" && bill) return null; // its buttons are on the bill
        if (part.type === "text" && lastOutput(message, "place_order")) return <p key={i} className="rise title text-3xl leading-tight">{part.text}</p>;
        // A question is the one thing to read here, so it is as big as the page's headings.
        if (part.type === "text" && next?.type === "data-asked") return <p key={i} className="rise title text-2xl leading-tight sm:text-3xl">{withoutStars(part.text)}</p>;
        return <PartView key={i} part={part} live={live} actions={actions} />;
      })}
      {groupLink && <div className="max-w-md rounded-3xl bg-paper p-5 shadow-lift"><ShareLink code={groupLink.split("/g/")[1]} /></div>}
      {live && !hasPictures(asked?.options) && <OtherDishes message={message} actions={actions} />}
      {m?.latency_ms !== undefined && (
        <p className="text-sm text-muted">
          {(m.latency_ms / 1000).toFixed(1)} s, {m.tool_calls} tool {m.tool_calls === 1 ? "call" : "calls"}, {m.model ?? "no AI model used"}
        </p>
      )}
    </div>
  );
}

function PartView({ part, live, actions }: { part: Part; live: boolean; actions: MessageActions }) {
  switch (part.type) {
    case "text":
      return part.text.trim() ? <p className="text-xl leading-snug font-semibold whitespace-pre-wrap">{withoutStars(part.text)}</p> : null;
    case "data-noted":
      return <Noted noted={part.data} actions={actions} />;
    case "data-asked":
      return live && part.data.options?.length ? <Choices options={part.data.options} onChoose={actions.send} /> : null;
    case "data-confirm":
      return live ? <Confirm confirm={part.data} actions={actions} /> : null;
    default:
      return null;
  }
}

function Confirm({ confirm, actions }: { confirm: GenieData["confirm"]; actions: MessageActions }) {
  return (
    <div className="flex flex-wrap gap-2">
      <button onClick={() => actions.send("yes")} className="btn btn-main flex-1 whitespace-nowrap">
        {confirm.stage === "high_value" ? `Yes, pay ${rupees(confirm.total)}` : "Yes, place this order"}
      </button>
      <button onClick={actions.edit} className="btn btn-quiet max-sm:flex-1">Change</button>
    </div>
  );
}

function Noted({ noted, actions }: { noted: GenieData["noted"]; actions: MessageActions }) {
  const what = [
    noted.allergens.length ? `no ${noted.allergens.map(allergenLabel).join(" or ")}` : "",
    noted.diet ? `only ${DIET_LABEL[noted.diet as Diet].toLowerCase()} food` : "",
  ].filter(Boolean).join(", ");
  return (
    <p className="w-fit rounded-xl bg-tint px-4 py-2.5 text-sm">
      <strong className="font-semibold">For this chat: {what}.</strong>{" "}
      {actions.isSaved(noted) ? "Saved to your profile." : (
        <button onClick={() => actions.saveNoted(noted)} className="font-bold underline underline-offset-2">Always do this</button>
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

/** `children` = the buttons, while the bill waits for a yes. */
export function Bill({ bill, children }: { bill: any; children?: React.ReactNode }) {
  return (
    <section aria-label="Your bill" className="rise grid max-w-2xl overflow-hidden rounded-3xl bg-paper shadow-lift sm:grid-cols-[2fr_3fr]">
      <DishPhotos names={bill.items.map((i: any) => i.name)} className="h-44 sm:h-full sm:min-h-60" />
      <div className="flex flex-col gap-4 p-5 sm:p-6">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="title text-xl">{bill.restaurant.name}</h2>
          <p className="shrink-0 font-bold">{bill.eta_minutes} min</p>
        </div>
        <ul className="space-y-1.5">
          {bill.items.map((i: any) => (
            <li key={i.dish_id} className="flex justify-between gap-3"><span>{i.quantity} × {i.name}</span><span className="tabular-nums">{rupees(i.line_total)}</span></li>
          ))}
        </ul>
        <div className="mt-auto border-t border-dashed border-muted/50 pt-3">
          <p className="flex items-baseline justify-between"><span className="font-bold">Total</span><strong className="title text-3xl tabular-nums">{rupees(bill.total)}</strong></p>
          <p className="text-sm text-muted">Free delivery to {bill.address}</p>
          {bill.over_stated_limit ? <p className="mt-1 text-sm font-semibold text-chilli">Above the {rupees(bill.over_stated_limit)} you mentioned</p>
            : bill.over_budget && <p className="mt-1 text-sm font-semibold text-chilli">Over your usual {rupees(bill.budget)} budget</p>}
        </div>
        {bill.unchecked_allergies && (
          <p className="rounded-2xl bg-tint px-4 py-3 text-sm">
            <strong className="font-bold text-chilli">We can&apos;t check for {bill.unchecked_allergies.join(" or ")}.</strong> Our menus don&apos;t list it. Ask the restaurant before you eat this.
          </p>
        )}
        {children}
      </div>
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
  // Each dish once: "Large", "Regular" and "Combo" have the same photo, and the first one is the best match.
  const seen = new Set<string>();
  const dishes = [0, 1].flatMap((n) => (found?.restaurants ?? []).flatMap((r: any) => (r.top_dishes[n] ? [{ ...r.top_dishes[n], restaurant: r.name }] : [])))
    .filter((d: any) => !picked.has(d.id)).sort((a: any, b: any) => alike(b) - alike(a))
    .filter((d: any) => { const dish = d.name.replace(/ \(.*/, ""); return !seen.has(dish) && seen.add(dish); }).slice(0, 8);
  if (!dishes.length || !actions.canSwap) return null;
  return (
    <section aria-label="Other dishes" className="pt-3">
      <h2 className="mb-3 text-lg font-bold">{picked.size ? "Or one of these instead" : "On the menu"}</h2>
      <ul className="-mx-4 flex snap-x scroll-px-4 gap-4 overflow-x-auto px-4 pb-3 sm:mx-0 sm:scroll-px-0 sm:px-0">
        {dishes.map((d: any, i: number) => (
          <li key={d.id} className="rise w-44 shrink-0 snap-start" style={{ animationDelay: `${i * 45}ms` }}>
            <button onClick={(e) => { flyToPlate(e.currentTarget.querySelector("img")); actions.choose(d.id); }} className="pick w-full">
              <DishCard name={d.name}>
                <span className="mt-0.5 flex gap-1.5 text-sm text-muted"><VegMark type={d.veg_type} />{d.restaurant}</span>
                <span className="mt-0.5 block text-sm font-semibold tabular-nums">{rupees(d.price)}, {d.eta_minutes} min</span>
              </DishCard>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
