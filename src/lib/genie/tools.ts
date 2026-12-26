// Genie is a real MCP client: it reaches Twiggy only through /mcp, with the user's own
// token, exactly like Claude Desktop or Cursor would.
import { createMCPClient } from "@ai-sdk/mcp";
import { dynamicTool, jsonSchema, type ToolSet } from "ai";
import { z } from "zod";
import type { GenieMessage } from "./gate";
import { checkDish, type DishFacts, type Profile } from "../commerce/guardrails";

/** What the user asked for in this chat. Enforced here, in code, on every tool call. */
export type TurnRules = {
  limit: number | null;
  limitIsFirm: boolean;
  stated: Profile;
  /** Allergies the menu has no data for. We warn about them, and refuse dishes with that food in their name. */
  unchecked: string[];
  /** "Cheapest" or "fastest" in this message. */
  sort: "price" | "eta" | null;
  /** Not enforced, only repeated to the model every turn: "2 dosas and an idli" has no single right number. */
  portions: number | null;
};
/** Answers offered when the user gave nothing to go on, next to the cuisines their city really has. */
const STARTERS = ["Something spicy", "Something light", "Under ₹200", "Ready in 30 minutes"];

type CallResult = { isError?: boolean; structuredContent?: unknown; content?: { type: string; text?: string }[] };
export type ToolOutput = Record<string, unknown>;

/** Never offered to the model. Our code calls it after a real "yes" (see gate.ts). */
const CODE_ONLY = new Set(["place_order"]);

export async function connectTwiggy(mcpUrl: string, token: string) {
  const client = await createMCPClient({
    transport: { type: "http", url: mcpUrl, headers: { Authorization: `Bearer ${token}` }, redirect: "error" },
  });

  async function call(name: string, args: Record<string, unknown> = {}): Promise<ToolOutput> {
    const r = (await client.callTool({ name, arguments: args })) as CallResult;
    if (!r.isError && r.structuredContent) return r.structuredContent as ToolOutput;
    const text = r.content?.find((c) => c.type === "text")?.text ?? "";
    try {
      const parsed = JSON.parse(text);
      if (parsed?.error) return parsed;
    } catch { /* the SDK's own input-validation errors are plain text */ }
    return { error: { code: "INVALID_TOOL_INPUT", message: text || "The tool call failed" } };
  }

  /** Call a tool under this chat's rules. The server's own checks still apply underneath. */
  async function callWithRules(name: string, args: Record<string, unknown>, { limit, limitIsFirm, stated, unchecked, sort }: TurnRules): Promise<ToolOutput> {
    switch (name) {
      case "search_restaurants": {
        const exclude = [...new Set([...((args.exclude_allergens as string[]) ?? []), ...stated.allergens])];
        return call(name, {
          ...args,
          ...(sort && { sort }),
          ...(exclude.length && { exclude_allergens: exclude }),
          ...(stated.diet !== "nonveg" && { diet: stated.diet }),
        });
      }
      case "get_menu":
        return blockOnMenu(await call(name, args), stated);
      case "add_to_cart": {
        const out = await call(name, args);
        const added = (out.added as { dish_id: string } | undefined)?.dish_id;
        const problem = unsafeItems(out.cart, stated, unchecked).find((i) => i.dish_id === added);
        if (!problem) return out;
        const undone = await call("update_cart_item", { dish_id: added, quantity: 0 });
        return { ...blocked([problem.reason]), cart: undone.cart };
      }
      case "preview_order": {
        const problems = unsafeItems(await call("view_cart"), stated, unchecked);
        if (problems.length) return blocked(problems.map((p) => p.reason));
        const bill = enforceLimit(await call(name, args), limit, limitIsFirm);
        return unchecked.length && !bill.error ? { ...bill, unchecked_allergies: unchecked } : bill;
      }
      default:
        return call(name, args);
    }
  }

  /** The model's toolbox. `onOutput` lets the UI's cart and order panels update live. */
  async function toolsForModel(rules: TurnRules, mustAsk: boolean, cuisines: string[], onOutput: (out: ToolOutput) => void = () => {}): Promise<ToolSet> {
    const { tools } = await client.listTools();
    const set: ToolSet = {};
    for (const t of tools) {
      if (CODE_ONLY.has(t.name)) continue;
      set[t.name] = dynamicTool({
        description: t.description,
        inputSchema: t.name === "preview_order" ? NOTE_SCHEMA : jsonSchema(t.inputSchema as Parameters<typeof jsonSchema>[0]),
        execute: async (args) => {
          // `note` is for the user, not for the server (see showPreview in agent.ts).
          const { note: _note, ...rest } = (args ?? {}) as Record<string, unknown>; // eslint-disable-line @typescript-eslint/no-unused-vars
          const out = await callWithRules(t.name, rest, rules);
          onOutput(t.name === "view_cart" ? { cart: out } : out);
          return out;
        },
        toModelOutput: ({ output }) => ({ type: "text", value: JSON.stringify(forModel(t.name, output as ToolOutput)) }),
      });
    }
    set.ask_user = dynamicTool({
      description: "Ask the user ONE short clarifying question, only when you can't pick a sensible dish without the answer. Ends your turn.",
      inputSchema: z.object({
        question: z.string().min(1).max(300).describe("One short question"),
        options: z.array(mustAsk ? z.enum([...cuisines, ...STARTERS]) : z.string().max(60)).max(4).default([])
          .describe("2 to 4 quick answers. Only cuisines ON OFFER, or dishes and restaurants a tool returned"),
      }),
      execute: async () => ({ asked: true }),
    });
    return set;
  }

  return { call, callWithRules, toolsForModel, close: () => client.close() };
}
export type Twiggy = Awaited<ReturnType<typeof connectTwiggy>>;

/** The preview ends the turn, so this is the model's one chance to explain its choice. */
const NOTE_SCHEMA = z.object({
  note: z.string().max(240).describe(
    "One short sentence for the user: why you picked this. If it isn't exactly what they asked for (unavailable, blocked by an allergy or diet, different cuisine or quantity), say that plainly. No question, no price.",
  ),
});

/** "under 300" is a promise. A preview above it goes back to the model, not to the user. */
export function enforceLimit(preview: ToolOutput, limit: number | null, firm = true): ToolOutput {
  if (limit === null || typeof preview.total !== "number" || preview.total <= limit) return preview;
  if (!firm) return { ...preview, over_stated_limit: limit };
  return {
    error: {
      code: "OVER_STATED_LIMIT",
      message: `Total ₹${preview.total} is above the ₹${limit} the user asked for. Change the cart to fit and preview again. If nothing fits, tell the user and ask if they want to go over.`,
    },
  };
}

const blocked = (reasons: string[]): ToolOutput => ({
  error: {
    code: "BREAKS_WHAT_USER_SAID",
    message: `Blocked, because of what the user said in this chat: ${reasons.join("; ")}. Remove it, tell the user, and offer something safe.`,
  },
});

/** Which of these foods a dish has in its name: "Fish Fry" → fish. */
export const foodsIn = (name: string, foods: string[]) => foods.filter((food) => name.toLowerCase().includes(food.replace(/(?:es|s)$/, "")));

/** Cart items that break an allergy or diet mentioned only in chat. */
export function unsafeItems(cart: unknown, stated: Profile, unchecked: string[] = []) {
  const items = (cart as { items?: (DishFacts & { dish_id: string })[] } | undefined)?.items ?? [];
  return items.flatMap((i) => {
    const named = foodsIn(i.name, unchecked);
    const reasons = [...checkDish(stated, i).map((v) => v.message), ...named.map((food) => `${i.name} is made with ${food}`)];
    return reasons.length ? [{ dish_id: i.dish_id, reason: reasons.join("; ") }] : [];
  });
}

function blockOnMenu(menu: ToolOutput, stated: Profile): ToolOutput {
  if (!Array.isArray(menu.dishes)) return menu;
  return {
    ...menu,
    dishes: (menu.dishes as (DishFacts & { blocked_reasons?: string[] })[]).map((d) => {
      const violations = checkDish(stated, d);
      if (!violations.length) return d;
      return { ...d, allowed_for_you: false, blocked_reasons: [...new Set([...(d.blocked_reasons ?? []), ...violations.map((v) => v.message)])] };
    }),
  };
}

// ---------- what the model reads ----------
// The UI gets the full tool output; the model gets a short version. Free LLM tiers allow
// only a few thousand tokens a minute, and a full menu alone is several thousand.

/* eslint-disable @typescript-eslint/no-explicit-any */
const dish = (d: any) => ({
  id: d.id, name: d.name, price: d.price, type: d.veg_type, spice: d.spice_level, eta: d.eta_minutes, rating: d.rating,
  ...(d.allergens?.length && { allergens: d.allergens }),
});

/** The LLM runs at another company. It doesn't need the user's name, email or address to pick food. */
const withoutAddress = ({ address: _address, ...rest }: any) => rest; // eslint-disable-line @typescript-eslint/no-unused-vars

/** Earlier turns also hold the address: in the bill's text, and in orders placed by code (not one of the model's tools). */
export const historyForModel = (messages: GenieMessage[]): GenieMessage[] =>
  messages.map((m) => m.role === "user" ? m : {
    ...m,
    parts: m.parts.map((p) => {
      if (p.type === "text") return { ...p, text: p.text.replace(/^(Total ₹.*? min), to .*$/m, "$1.") };
      if (p.type === "dynamic-tool" && p.toolName === "place_order" && p.state === "output-available") return { ...p, output: withoutAddress(p.output) };
      return p;
    }),
  });

export function forModel(tool: string, out: any): unknown {
  if (!out || out.error) return out;
  switch (tool) {
    case "search_restaurants":
      return {
        count: out.count,
        ...(out.hint && { hint: out.hint }),
        ...(out.separate_orders && { separate_orders: out.separate_orders }),
        hidden_for_diet_or_allergens: out.excluded_dishes_for_your_profile,
        restaurants: out.restaurants.map((r: any) => ({ id: r.id, name: r.name, cuisine: r.cuisine, rating: r.rating, dishes: r.top_dishes.map(dish) })),
      };
    case "get_menu":
      return {
        restaurant: { id: out.restaurant.id, name: out.restaurant.name, accepting_orders: out.restaurant.accepting_orders },
        notice: out.notice,
        dishes: out.dishes.filter((d: any) => d.allowed_for_you).map(dish),
        blocked: out.dishes.filter((d: any) => !d.allowed_for_you).map((d: any) => `${d.name}: ${d.blocked_reasons?.join("; ")}`),
      };
    case "preview_order": {
      // The model never sees a confirmation id, so it can't leak or misuse one.
      const { confirmation_id: _id, next_step: _next, expires_at: _exp, ...rest } = out; // eslint-disable-line @typescript-eslint/no-unused-vars
      return withoutAddress(rest);
    }
    case "get_profile":
      return { diet: out.diet, allergens: out.allergens, city: out.city, default_budget: out.default_budget };
    case "group_order":
      // The app shows the link and the names. Friends typed those names, so the model doesn't need them either.
      return out.open ? { open: true, people: out.people.length, needs: out.needs, total: out.total, unsafe: out.unsafe, note: "The app shows the link below your reply. Don't write a link or a placeholder yourself." } : out;
    case "list_orders":
      return { ...out, orders: out.orders.map(withoutAddress) };
    default:
      return withoutAddress(out);
  }
}
