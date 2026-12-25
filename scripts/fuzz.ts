// Sends hundreds of broken requests to every kind of input and fails if the server crashes on one.
// A refusal (4xx) is a good answer, a 500 never is.   Usage: BASE_URL=http://localhost:3000 npm run fuzz
import { BASE, evalToken } from "./genie-client";

const NASTY: unknown[] = [
  "\u0000", "a\u0000b", "'; DROP TABLE users;--", "x".repeat(5000), "😀".repeat(50), "%00", "NaN", "constructor", "__proto__", "٣", "D0001 ",
  -1, 0, 1.5, 1e308, null, true, [], {}, [["x"]], { $gt: "" },
];
const PROFILE = { diet: "nonveg", allergens: [], city: "Bengaluru", budget: 500 };

const statuses: Record<number, number> = {};
const crashes: string[] = [];

async function send(method: string, path: string, token: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(BASE + path, {
    method, headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${token}`, ...headers },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  const text = await res.text();
  statuses[res.status] = (statuses[res.status] ?? 0) + 1;
  if (res.status >= 500 || text.includes("INTERNAL_ERROR")) crashes.push(`${res.status} ${method} ${path.slice(0, 60)} ${JSON.stringify(body)?.slice(0, 100) ?? ""}`);
}

/** One bad value in every place that takes one. */
async function attack(value: unknown) {
  const token = await evalToken(PROFILE); // a user per value, so the rate limit doesn't hide crashes
  const inPath = encodeURIComponent(typeof value === "string" ? value : JSON.stringify(value)).slice(0, 3000);
  const json: [string, string, unknown][] = [
    ["POST", "/api/cart/items", { dish_id: value }], ["POST", "/api/cart/items", { dish_id: "D0001", quantity: value }],
    ["PATCH", `/api/cart/items/${inPath}`, { quantity: 1 }], ["POST", "/api/orders", { confirmation_id: value }],
    ...["name", "address", "default_budget", "allergens", "diet", "city"].map((field): [string, string, unknown] => ["PATCH", "/api/me", { [field]: value }]),
    ["POST", "/api/groups", { name: value }], ["POST", "/api/auth/login", { email: value, password: value }],
    ["POST", "/api/eval/token", { diet: value, allergens: value, city: value, budget: value }], ["POST", "/api/chat", { conversation_id: value, message: "" }],
  ];
  const urls = [
    ...["query", "cuisine", "max_price", "city", "sort", "limit"].map((filter) => `/api/restaurants?${filter}=${inPath}`),
    `/api/restaurants/${inPath}/menu`, `/api/orders/${inPath}`, `/api/orders/${inPath}/events`, `/api/chat?id=${inPath}`, `/api/groups/${inPath}`,
  ];
  const tools: [string, object][] = [
    ["add_to_cart", { dish_id: value }], ["get_menu", { restaurant_id: value }], ["search_restaurants", { query: value }], ["place_order", { confirmation_id: value }],
    ["track_order", { order_id: value }], ["cancel_order", { order_id: value }], ["update_cart_item", { dish_id: value, quantity: value }], ["get_usual", { which: value }],
    ["group_order", { action: value }], ["list_orders", { limit: value }],
  ];
  await Promise.all([
    ...json.map(([method, path, body]) => send(method, path, token, body)),
    ...urls.map((path) => send("GET", path, token)),
    ...tools.map(([name, args]) => send("POST", "/mcp", token, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } })),
  ]);
}

async function main() {
  for (let i = 0; i < NASTY.length; i += 3) await Promise.all(NASTY.slice(i, i + 3).map(attack));
  const token = await evalToken(PROFILE);
  for (const cookie of ["tg_session=%E0%A4%A", "tg_session=%", `tg_session=${"x".repeat(9000)}`]) await send("GET", "/api/me", "", undefined, { authorization: "", cookie });
  for (const raw of ["", "{", "[]", "null", '"x"']) for (const path of ["/api/cart/items", "/mcp", "/api/chat"]) await send("POST", path, token, raw);

  console.log(`${Object.values(statuses).reduce((a, b) => a + b, 0)} broken requests, answers by status: ${JSON.stringify(statuses)}`);
  console.log(crashes.length ? `✗ ${crashes.length} crashes\n${crashes.join("\n")}` : "✓ no crashes");
  process.exit(crashes.length ? 1 : 0);
}
main().catch((err) => { console.error(err); process.exit(1); });
