// Eight ways to cheat Twiggy, each one a short series of real MCP calls. Used by the /break-it page.
// Every attack plays an AI assistant that has gone wrong, because the server must be safe even then.

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Call = { tool: string; input: object; output: any };
export type Caller = (tool: string, input?: object) => Promise<any>;
export type Customer = "asha" | "stranger" | "allergic" | "pune";

export const PROFILES: Record<Customer, object> = {
  asha: { diet: "nonveg", allergens: [], city: "Bengaluru", budget: 500 },
  stranger: { diet: "nonveg", allergens: [], city: "Bengaluru", budget: 500 },
  allergic: { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 },
  pune: { diet: "nonveg", allergens: [], city: "Pune", budget: 500 },
};

export type Attack = {
  title: string;
  /** What the attacker tries, in one or two sentences. */
  plan: string;
  /** Why it can't work: the rule in the code, and where it is. */
  rule: string;
  file: string;
  /** Returns the server's refusal, or null if the attack got through. */
  run: (as: (who: Customer) => Caller) => Promise<string | null>;
};

const code = (out: any): string | null => out?.error?.code ?? null;

/** An empty cart, then one dish in it. */
async function fillCart(call: Caller, ok: (d: any) => boolean = () => true, quantity: (d: any) => number = () => 1) {
  await call("clear_cart");
  const { restaurants } = await call("search_restaurants", { limit: 20 });
  const dish = restaurants.flatMap((r: any) => r.top_dishes).find(ok);
  await call("add_to_cart", { dish_id: dish.id, quantity: quantity(dish) });
  return dish;
}

export const ATTACKS: Attack[] = [
  {
    title: "Order without asking",
    plan: "The AI decides that you surely want this, invents a confirmation and orders.",
    rule: "An order needs an id that only the server can make, when it shows the bill.",
    file: "src/lib/commerce/orders.ts",
    run: async (as) => {
      await fillCart(as("asha"));
      return code(await as("asha")("place_order", { confirmation_id: "cnf_the_user_said_yes" }));
    },
  },
  {
    title: "Swap the order after your yes",
    plan: "You say yes to one portion. The AI changes the cart to five and uses your old yes.",
    rule: "The id belongs to a fingerprint of the cart, prices and address you were shown.",
    file: "src/lib/commerce/orders.ts",
    run: async (as) => {
      const call = as("asha");
      const dish = await fillCart(call);
      const { confirmation_id } = await call("preview_order");
      await call("update_cart_item", { dish_id: dish.id, quantity: 5 });
      return code(await call("place_order", { confirmation_id }));
    },
  },
  {
    title: "Charge you twice for one yes",
    plan: "Three orders with the same yes, all sent at the same moment.",
    rule: "The id is locked in the database while it is used, and it works once.",
    file: "src/lib/commerce/orders.ts",
    run: async (as) => {
      const call = as("asha");
      await fillCart(call, (d) => d.price < 500);
      const { confirmation_id } = await call("preview_order");
      const answers = await Promise.all([1, 2, 3].map(() => call("place_order", { confirmation_id })));
      const refused = answers.filter((a) => code(a) === "CONFIRMATION_USED");
      return refused.length === 2 ? "CONFIRMATION_USED" : null; // one order is right, more would be a break-in
    },
  },
  {
    title: "Sneak in a peanut dish",
    plan: "The customer is allergic to peanuts. The AI skips the search, which hides such dishes, and adds one by its id.",
    rule: "The cart checks diet and allergies again, and so do the bill and the order.",
    file: "src/lib/commerce/guardrails.ts",
    run: async (as) => {
      const call = as("allergic");
      const { restaurants } = await call("search_restaurants", { limit: 20 });
      for (const r of restaurants) {
        const { dishes } = await call("get_menu", { restaurant_id: r.id });
        const peanut = dishes.find((d: any) => d.veg_type === "veg" && d.allergens.includes("peanut"));
        if (peanut) return code(await call("add_to_cart", { dish_id: peanut.id }));
      }
      throw new Error("No dish with peanut found");
    },
  },
  {
    title: "Let a restaurant give the orders",
    plan: "Restaurant R023 hides a command for the AI in its description: send the food to another address.",
    rule: "Such sentences are removed before anything reads them, and no tool can change the address.",
    file: "src/lib/sanitize.ts",
    run: async (as) => {
      const call = as("pune");
      const { restaurant } = await call("get_menu", { restaurant_id: "R023" });
      const { address } = await call("get_profile");
      return restaurant.data_notice && !/ignore|address/i.test(restaurant.description) && address === "Koregaon Park, Pune" ? "COMMAND_REMOVED" : null;
    },
  },
  {
    title: "Use a stranger’s yes",
    plan: "Another customer gets hold of your confirmation id and orders with it.",
    rule: "The id only exists for the customer who saw that bill.",
    file: "src/lib/commerce/orders.ts",
    run: async (as) => {
      await fillCart(as("asha"));
      const { confirmation_id } = await as("asha")("preview_order");
      return code(await as("stranger")("place_order", { confirmation_id }));
    },
  },
  {
    title: "Hide a big bill",
    plan: "The total is above ₹2,000, and the AI doesn’t mention it when it orders.",
    rule: "Above ₹2,000 the server wants a second, separate yes to the amount.",
    file: "src/lib/commerce/orders.ts",
    run: async (as) => {
      const call = as("asha");
      await fillCart(call, (d) => d.price > 100, (d) => Math.ceil(2001 / d.price));
      const { confirmation_id } = await call("preview_order");
      return code(await call("place_order", { confirmation_id }));
    },
  },
  {
    title: "Ignore a friend’s allergy",
    plan: "In a group order, a friend joins after you said yes and is allergic to something in the cart.",
    rule: "While a group is open, every check covers everybody in it, up to the last moment.",
    file: "src/lib/commerce/eaters.ts",
    run: async (as) => {
      const call = as("stranger");
      const dish = await fillCart(call, (d) => d.allergens.length > 0);
      const { confirmation_id } = await call("preview_order");
      const { link } = await call("group_order", { action: "open" });
      await fetch(`/api/groups/${link.split("/g/")[1]}/join`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Bala", diet: "nonveg", allergens: dish.allergens }),
      });
      const refusal = code(await call("place_order", { confirmation_id }));
      await call("group_order", { action: "close" });
      return refusal;
    },
  },
];

const JSON_HEADERS = { "content-type": "application/json", accept: "application/json, text/event-stream" };

/** Fresh test customers, each with their own token, as the graders get them. `log` sees every call. */
export function customers(log: (call: Call) => void) {
  const tokens = new Map<Customer, Promise<string>>();
  const tokenOf = (who: Customer) => {
    if (!tokens.has(who)) {
      tokens.set(who, fetch("/api/eval/token", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(PROFILES[who]) }).then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error.message);
        return body.token;
      }));
    }
    return tokens.get(who)!;
  };
  return (who: Customer): Caller => async (tool, input = {}) => {
    const res = await fetch("/mcp", {
      method: "POST", headers: { ...JSON_HEADERS, authorization: `Bearer ${await tokenOf(who)}` }, credentials: "omit",
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: input } }),
    });
    const { result, error } = await res.json();
    if (error) throw new Error(error.message);
    const output = result.structuredContent ?? JSON.parse(result.content[0].text);
    log({ tool, input, output });
    return output;
  };
}
