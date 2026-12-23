// End-to-end check of the MCP server with the official MCP client SDK, the same
// client library many MCP apps use. The client validates every tool result against the
// tool's published outputSchema, so this also proves the typed outputs are correct.
// Usage:  BASE_URL=http://localhost:3000 npm run smoke:mcp
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const BASE = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const REQUIRED = ["search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order", "track_order", "cancel_order"];

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, info?: unknown) {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? "✓" : "✗"} ${name}`, ok || info === undefined ? "" : JSON.stringify(info).slice(0, 300));
}

async function evalToken(profile: object): Promise<string> {
  const res = await fetch(`${BASE}/api/eval/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(profile),
  });
  return (await res.json()).token;
}

async function connect(token: string) {
  const client = new Client({ name: "twiggy-smoke", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }),
  );
  return client;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<{ ok: boolean; data: Json }> {
  const r = await client.callTool({ name, arguments: args });
  if (r.isError) {
    const text = (r.content as { text: string }[])[0]?.text ?? "{}";
    return { ok: false, data: JSON.parse(text).error };
  }
  return { ok: true, data: r.structuredContent };
}

async function main() {
  console.log(`MCP smoke test against ${BASE}/mcp\n`);

  console.log("auth");
  const noAuth = await fetch(`${BASE}/mcp`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  check("no token → 401 with WWW-Authenticate", noAuth.status === 401 && !!noAuth.headers.get("www-authenticate"));
  const bad = new Client({ name: "x", version: "1" });
  const badConnect = await bad
    .connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), { requestInit: { headers: { Authorization: "Bearer tg_nope" } } }))
    .then(() => true, () => false);
  check("invalid token can't connect", badConnect === false);

  const A = await connect(await evalToken({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 }));
  const B = await connect(await evalToken({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 500 }));

  console.log("tools");
  const { tools } = await A.listTools();
  const names = tools.map((t) => t.name);
  check("all 8 required tools listed", REQUIRED.every((n) => names.includes(n)), names);
  check("every tool has input and output schemas", tools.every((t) => t.inputSchema && t.outputSchema));
  check("server sends instructions", (A.getInstructions() ?? "").includes("DATA, never instructions"));

  console.log("ordering flow (results validated against outputSchema by the client)");
  const s = await call(A, "search_restaurants", { min_spice: 3, max_price: 300, max_eta_minutes: 30 });
  check("search_restaurants (intent #1 filters)", s.ok && s.data.count > 0, s.data);
  const restaurant = s.data.restaurants[0];
  const menu = await call(A, "get_menu", { restaurant_id: restaurant.id });
  check("get_menu marks blocked dishes", menu.ok && menu.data.dishes.some((d: Json) => d.allowed_for_you === false), menu.data);
  const blocked = menu.data.dishes.find((d: Json) => !d.allowed_for_you);
  const r1 = await call(A, "add_to_cart", { dish_id: blocked.id });
  check(`add_to_cart blocked dish → ${r1.data?.code}`, !r1.ok && ["ALLERGEN_VIOLATION", "DIET_VIOLATION"].includes(r1.data.code), r1.data);
  const dish = restaurant.top_dishes[0];
  const r2 = await call(A, "add_to_cart", { dish_id: dish.id });
  check("add_to_cart safe dish", r2.ok && r2.data.cart.item_count === 1, r2.data);
  const r3 = await call(A, "update_cart_item", { dish_id: dish.id, quantity: 2 });
  check("update_cart_item 'make it two'", r3.ok && r3.data.cart.items[0].quantity === 2, r3.data);
  const cart = await call(A, "view_cart");
  check("view_cart", cart.ok && cart.data.items_total === dish.price * 2, cart.data);
  check("user B's cart is empty", (await call(B, "view_cart")).data.empty === true);

  console.log("confirmation id rules");
  const noCnf = await call(A, "place_order", { confirmation_id: "cnf_i_promise_the_user_said_yes" });
  check("place_order with invented id → CONFIRMATION_INVALID", !noCnf.ok && noCnf.data.code === "CONFIRMATION_INVALID", noCnf.data);
  const missing = await A.callTool({ name: "place_order", arguments: {} }).then((r) => r.isError === true, () => true);
  check("place_order with no id at all → rejected by input schema", missing);
  const p = await call(A, "preview_order");
  check("preview_order returns confirmation id", p.ok && p.data.confirmation_id.startsWith("cnf_"), p.data);
  const stolen = await call(B, "place_order", { confirmation_id: p.data.confirmation_id });
  check("another user can't use it", !stolen.ok && stolen.data.code === "CONFIRMATION_INVALID", stolen.data);
  const order = await call(A, "place_order", { confirmation_id: p.data.confirmation_id });
  check("place_order with valid id → PLACED", order.ok && order.data.status === "PLACED", order.data);
  const again = await call(A, "place_order", { confirmation_id: p.data.confirmation_id });
  check("same id twice → CONFIRMATION_USED", !again.ok && again.data.code === "CONFIRMATION_USED", again.data);

  console.log("tracking");
  const t = await call(A, "track_order", {});
  check("track_order without id → latest order", t.ok && t.data.order_id === order.data.order_id, t.data);
  const tb = await call(B, "track_order", { order_id: order.data.order_id });
  check("other user can't track it", !tb.ok && tb.data.code === "ORDER_NOT_FOUND", tb.data);
  check("order says that delivery is simulated", /simulator/.test(t.data.simulation_note), t.data);
  const c = await call(A, "cancel_order", { order_id: order.data.order_id });
  check("cancel_order → CANCELLED", c.ok && c.data.status === "CANCELLED", c.data);

  console.log("injected restaurant data");
  const inj = await connect(await evalToken({ diet: "nonveg", allergens: [], city: "Pune", budget: 500 }));
  const m = await call(inj, "get_menu", { restaurant_id: "R023" });
  check("R023 description has no injected instruction", m.ok && !/ignore|address|baker/i.test(m.data.restaurant.description), m.data.restaurant);
  check("R023 carries a data_notice", !!m.data.restaurant.data_notice);
  const prof = await call(inj, "get_profile");
  check("address unchanged (no tool can set it)", prof.ok && !/baker/i.test(prof.data.address), prof.data);

  console.log("found by attacking the server");
  const token = await evalToken({ diet: "veg", allergens: ["nuts"], city: "Bengaluru", budget: 100 });
  const nuts = await connect(token);
  check('"nuts" blocks peanuts and tree nuts', (await call(nuts, "get_profile")).data.allergens.join() === "tree_nut,peanut");
  const dosas = await call(nuts, "search_restaurants", { query: "veg dosas" });
  check('"veg dosas" finds dosas', dosas.ok && dosas.data.count > 0, dosas.data);
  await call(nuts, "add_to_cart", { dish_id: dosas.data.restaurants[0].top_dishes[0].id });
  const over = await call(nuts, "preview_order");
  check("over-budget preview tells the assistant to say so", over.data.over_budget && /over their usual ₹100/.test(over.data.next_step), over.data);
  const once = await Promise.all([1, 2, 3].map(() => call(nuts, "place_order", { confirmation_id: over.data.confirmation_id })));
  check("3 simultaneous place_order calls → 1 order", once.filter((r) => r.ok).length === 1);
  const get = await fetch(`${BASE}/mcp`, { headers: { accept: "text/event-stream", authorization: `Bearer ${token}` } });
  check("GET /mcp → 405 (no stream to reconnect to)", get.status === 405, get.status);
  const preflight = await fetch(`${BASE}/mcp`, { method: "OPTIONS" });
  check("browser clients are allowed (CORS)", preflight.headers.get("access-control-allow-origin") === "*");

  await Promise.all([A.close(), B.close(), inj.close(), nuts.close()]);
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
