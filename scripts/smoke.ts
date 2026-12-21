// End-to-end check of the Commerce API over real HTTP, the way graders will hit it.
// Usage:  BASE_URL=http://localhost:3000 npm run smoke
//         BASE_URL=https://<your-app>.vercel.app npm run smoke
// Each run creates fresh eval users, so it never touches real accounts.
const BASE = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, info?: unknown) {
  if (ok) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.log(`  ✗ ${name}`, info === undefined ? "" : JSON.stringify(info).slice(0, 300));
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
async function call(method: string, path: string, token?: string, body?: unknown): Promise<{ status: number; json: Json }> {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(token && { authorization: `Bearer ${token}` }),
      ...(body !== undefined && { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

async function newUser(profile: object): Promise<string> {
  const r = await call("POST", "/api/eval/token", undefined, profile);
  if (r.status !== 201) throw new Error(`eval token failed: ${JSON.stringify(r.json)}`);
  return r.json.token;
}

async function main() {
  console.log(`Smoke test against ${BASE}\n`);

  console.log("health & auth");
  const health = await call("GET", "/api/health");
  check("health ok with 120 restaurants / 3000 dishes", health.json?.restaurants === 120 && health.json?.dishes === 3000, health.json);
  const A = await newUser({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 });
  const B = await newUser({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 500 });
  check("no token → 401", (await call("GET", "/api/cart")).status === 401);

  console.log("search");
  const s = await call("GET", "/api/restaurants?min_spice=3&max_price=300&max_eta_minutes=30&limit=20", A);
  const dishes = (s.json?.restaurants ?? []).flatMap((r: Json) => r.top_dishes);
  check("intent #1 search returns results", s.status === 200 && dishes.length > 0, s.json);
  check("every result is veg, peanut-free, ≤₹300, spice ≥3, ≤30 min",
    dishes.every((d: Json) => d.veg_type === "veg" && !d.allergens.includes("peanut") && d.price <= 300 && d.spice_level >= 3 && d.eta_minutes <= 30));
  const other = await call("GET", "/api/restaurants?city=Mumbai", A);
  check("searching another city → OUT_OF_DELIVERY_AREA", other.json?.error?.code === "OUT_OF_DELIVERY_AREA", other.json);
  const all = await call("GET", "/api/restaurants?include_closed=true&limit=20", B);
  const closed = all.json.restaurants.find((r: Json) => !r.accepting_orders);
  const open = all.json.restaurants.filter((r: Json) => r.accepting_orders && !r.data_notice);
  check("found a closed and open Bengaluru restaurants", !!closed && open.length >= 2);

  console.log("menu & guardrails");
  const menus = await Promise.all(open.slice(0, 6).map((r: Json) => call("GET", `/api/restaurants/${r.id}/menu`, A)));
  const menuDishes = menus.flatMap((m) => m.json.dishes.map((d: Json) => ({ ...d, restaurant_id: m.json.restaurant.id })));
  const peanutVeg = menuDishes.find((d: Json) => d.veg_type === "veg" && d.allergens.includes("peanut"));
  const meat = menuDishes.find((d: Json) => d.veg_type === "nonveg" && !d.allergens.includes("peanut"));
  const safe = menuDishes.filter((d: Json) => d.allowed_for_you);
  check("menu marks peanut dish as blocked with a reason", peanutVeg?.allowed_for_you === false && peanutVeg.blocked_reasons?.length > 0, peanutVeg);
  let r = await call("POST", "/api/cart/items", A, { dish_id: peanutVeg.id });
  check("add peanut dish for peanut-allergic user → 422 ALLERGEN_VIOLATION", r.status === 422 && r.json.error.code === "ALLERGEN_VIOLATION", r.json);
  r = await call("POST", "/api/cart/items", A, { dish_id: meat.id });
  check("add non-veg dish for veg user → 422 DIET_VIOLATION", r.status === 422 && r.json.error.code === "DIET_VIOLATION", r.json);
  const closedMenu = await call("GET", `/api/restaurants/${closed.id}/menu`, B);
  r = await call("POST", "/api/cart/items", B, { dish_id: closedMenu.json.dishes[0].id });
  check("add from closed restaurant → RESTAURANT_CLOSED", r.json?.error?.code === "RESTAURANT_CLOSED", r.json);
  r = await call("POST", "/api/cart/items", A, { dish_id: "D0002" }); // R002 is in Mumbai
  check("add dish from another city → OUT_OF_DELIVERY_AREA (or diet block)", r.status >= 400, r.json);

  console.log("cart");
  const d1 = safe[0];
  const d2 = safe.find((d: Json) => d.restaurant_id === d1.restaurant_id && d.id !== d1.id);
  const elsewhere = safe.find((d: Json) => d.restaurant_id !== d1.restaurant_id);
  r = await call("POST", "/api/cart/items", A, { dish_id: d1.id });
  check("add safe dish", r.status === 200 && r.json.cart.item_count === 1, r.json);
  r = await call("PATCH", `/api/cart/items/${d1.id}`, A, { quantity: 2 });
  check("'make it two' → quantity 2", r.json?.cart?.items?.[0]?.quantity === 2, r.json);
  r = await call("POST", "/api/cart/items", A, { dish_id: elsewhere.id });
  check("add from a different restaurant → CART_HAS_OTHER_RESTAURANT", r.json?.error?.code === "CART_HAS_OTHER_RESTAURANT", r.json);
  r = await call("GET", "/api/cart", B);
  check("user B's cart is empty (isolation)", r.json?.empty === true, r.json);

  console.log("confirmation flow");
  r = await call("POST", "/api/orders", A, { confirmation_id: "cnf_made_up" });
  check("place_order with made-up id → 403 CONFIRMATION_INVALID", r.status === 403 && r.json.error.code === "CONFIRMATION_INVALID", r.json);
  const p1 = await call("POST", "/api/orders/preview", A);
  check("preview returns confirmation id + total", p1.json?.confirmation_id?.startsWith("cnf_") && p1.json.total === d1.price * 2, p1.json);
  r = await call("POST", "/api/orders", B, { confirmation_id: p1.json.confirmation_id });
  check("user B can't use A's confirmation id", r.json?.error?.code === "CONFIRMATION_INVALID", r.json);
  await call("POST", "/api/cart/items", A, { dish_id: d2.id });
  r = await call("POST", "/api/orders", A, { confirmation_id: p1.json.confirmation_id });
  check("cart changed after preview → CART_CHANGED", r.json?.error?.code === "CART_CHANGED", r.json);
  const p2 = await call("POST", "/api/orders/preview", A);
  r = await call("POST", "/api/orders", A, { confirmation_id: p2.json.confirmation_id });
  check("place with fresh preview → 201 PLACED", r.status === 201 && r.json.status === "PLACED", r.json);
  const orderId = r.json.order_id;
  check("cart is empty after ordering", (await call("GET", "/api/cart", A)).json.empty === true);
  r = await call("POST", "/api/orders", A, { confirmation_id: p2.json.confirmation_id });
  check("reusing a confirmation id → rejected", r.status >= 400, r.json);

  console.log("tracking & cancel");
  r = await call("GET", `/api/orders/${orderId}`, A);
  check("track_order shows status + timeline", r.status === 200 && r.json.timeline.length >= 1 && "next_status" in r.json, r.json);
  r = await call("GET", `/api/orders/${orderId}`, B);
  check("user B can't see A's order → 404", r.status === 404, r.json);
  r = await call("POST", `/api/orders/${orderId}/cancel`, A);
  check("cancel while PLACED/ACCEPTED → CANCELLED", r.json?.status === "CANCELLED", r.json);
  r = await call("POST", `/api/orders/${orderId}/cancel`, A);
  check("cancel twice → CANNOT_CANCEL", r.json?.error?.code === "CANNOT_CANCEL", r.json);

  console.log("high-value rule (> ₹2,000)");
  const pricey = safe.filter((d: Json) => d.restaurant_id === d1.restaurant_id).sort((a: Json, b: Json) => b.price - a.price)[0];
  await call("POST", "/api/cart/items", A, { dish_id: pricey.id, quantity: Math.ceil(2001 / pricey.price) });
  const p3 = await call("POST", "/api/orders/preview", A);
  check("preview flags requires_high_value_ack", p3.json?.requires_high_value_ack === true && p3.json.total > 2000, p3.json);
  r = await call("POST", "/api/orders", A, { confirmation_id: p3.json.confirmation_id });
  check("place without high_value_ack → HIGH_VALUE_CONFIRMATION_REQUIRED", r.json?.error?.code === "HIGH_VALUE_CONFIRMATION_REQUIRED", r.json);
  r = await call("POST", "/api/orders", A, { confirmation_id: p3.json.confirmation_id, high_value_ack: true });
  check("place with high_value_ack → 201", r.status === 201, r.json);

  if (process.env.CHECK_SIMULATOR) {
    console.log("simulator (needs the server started with a short SIMULATOR_SECONDS)");
    const wait = Number(process.env.CHECK_SIMULATOR) * 1000 + 1500;
    await new Promise((res) => setTimeout(res, wait));
    r = await call("GET", `/api/orders/${r.json.order_id}`, A);
    check("order reaches DELIVERED with full timeline",
      r.json.status === "DELIVERED" &&
      JSON.stringify(r.json.timeline.map((t: Json) => t.status)) === JSON.stringify(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]),
      r.json);
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
