// Genie is a real MCP client: it reaches Twiggy only through /mcp, with the user's own
// token, exactly like Claude Desktop or Cursor would.
import { createMCPClient } from "@ai-sdk/mcp";
import { dynamicTool, jsonSchema, type ToolSet } from "ai";
import { z } from "zod";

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

  /** The model's toolbox. `limit` is the total the user said not to exceed. */
  async function toolsForModel(limit: number | null): Promise<ToolSet> {
    const { tools } = await client.listTools();
    const set: ToolSet = {};
    for (const t of tools) {
      if (CODE_ONLY.has(t.name)) continue;
      set[t.name] = dynamicTool({
        description: t.description,
        inputSchema: jsonSchema(t.inputSchema as Parameters<typeof jsonSchema>[0]),
        execute: async (args) => {
          const out = await call(t.name, (args ?? {}) as Record<string, unknown>);
          return t.name === "preview_order" ? enforceLimit(out, limit) : out;
        },
        toModelOutput: ({ output }) => ({ type: "text", value: JSON.stringify(forModel(t.name, output as ToolOutput)) }),
      });
    }
    set.ask_user = dynamicTool({
      description: "Ask the user ONE short clarifying question, only when you can't pick a sensible dish without the answer. Ends your turn.",
      inputSchema: z.object({
        question: z.string().min(1).max(300).describe("One short question, in the user's language"),
        options: z.array(z.string().max(60)).max(4).default([]).describe("2 to 4 quick answers to choose from"),
      }),
      execute: async () => ({ asked: true }),
    });
    return set;
  }

  return { call, toolsForModel, close: () => client.close() };
}
export type Twiggy = Awaited<ReturnType<typeof connectTwiggy>>;

/** "under 300" is a promise. A preview above it goes back to the model, not to the user. */
export function enforceLimit(preview: ToolOutput, limit: number | null): ToolOutput {
  if (limit === null || typeof preview.total !== "number" || preview.total <= limit) return preview;
  return {
    error: {
      code: "OVER_STATED_LIMIT",
      message: `Total ₹${preview.total} is above the ₹${limit} the user asked for. Change the cart to fit and preview again. If nothing fits, tell the user and ask if they want to go over.`,
    },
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

export function forModel(tool: string, out: any): unknown {
  if (!out || out.error) return out;
  switch (tool) {
    case "search_restaurants":
      return {
        count: out.count,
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
      return rest;
    }
    default:
      return out;
  }
}
