import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { distanceKm, etaMinutes, travelMinutes } from "../src/lib/commerce/eta";
import { checkDish, dietAllows } from "../src/lib/commerce/guardrails";
import { allBlockedHint, blockedHint, cheapestByCuisine, filterCatalogue, listCuisines, nameOnlyHint, offersFor, noMatchHint, searchSchema, searchTogether, splitDishes, wordsToFilters } from "../src/lib/commerce/search";
import type { Dish, Restaurant } from "../src/lib/commerce/catalog";
import { statusAt } from "../src/lib/commerce/simulator";
import { CITIES } from "../src/lib/cities";

// ---------- ETA ----------

test("ETA = prep + travel at 20 km/h", () => {
  assert.equal(travelMinutes(10), 30);
  assert.equal(travelMinutes(0.1), 1); // always round up
  assert.equal(etaMinutes(15, 5), 30);
  const km = distanceKm({ lat: 12.9716, lng: 77.5946 }, { lat: 12.9716, lng: 77.6046 });
  assert.ok(km > 1.0 && km < 1.2, `0.01° of longitude near Bengaluru ≈ 1.08 km, got ${km}`);
});

// ---------- diet & allergens ----------

const dish = (over: Partial<Dish>): Dish => ({
  id: "D9999", restaurant_id: "R999", name: "Test", veg_type: "veg", jain_friendly: false,
  spice_level: 2, allergens: [], price: 200, prep_minutes: 15, rating: 4, ...over,
});

test("diet rules for every diet", () => {
  const veg = dish({}), jain = dish({ jain_friendly: true }), egg = dish({ veg_type: "egg" }), meat = dish({ veg_type: "nonveg" });
  assert.deepEqual([veg, jain, egg, meat].map((d) => dietAllows("nonveg", d)), [true, true, true, true]);
  assert.deepEqual([veg, jain, egg, meat].map((d) => dietAllows("eggetarian", d)), [true, true, true, false]);
  assert.deepEqual([veg, jain, egg, meat].map((d) => dietAllows("veg", d)), [true, true, false, false]);
  assert.deepEqual([veg, jain, egg, meat].map((d) => dietAllows("jain", d)), [false, true, false, false]);
});

test("allergen check finds every matching allergen", () => {
  const v = checkDish({ diet: "nonveg", allergens: ["peanut", "dairy"] }, dish({ allergens: ["peanut", "dairy", "gluten"] }));
  assert.equal(v.length, 1);
  assert.equal(v[0].code, "ALLERGEN");
  assert.deepEqual(v[0].code === "ALLERGEN" && v[0].allergens, ["peanut", "dairy"]);
});

test("egg dish is blocked for egg allergy even if its allergen list forgot egg", () => {
  const v = checkDish({ diet: "nonveg", allergens: ["egg"] }, dish({ veg_type: "egg", allergens: [] }));
  assert.equal(v[0]?.code, "ALLERGEN");
});

test("a dish can break diet AND allergens at once", () => {
  const v = checkDish({ diet: "veg", allergens: ["shellfish"] }, dish({ veg_type: "nonveg", allergens: ["shellfish"] }));
  assert.deepEqual(v.map((x) => x.code), ["DIET", "ALLERGEN"]);
});

// ---------- search over the real dataset ----------

const allRestaurants: Restaurant[] = JSON.parse(readFileSync(join(__dirname, "..", "data", "restaurants.json"), "utf8"))
  .map((r: Restaurant & { description: string }) => ({ ...r, description_safe: r.description, injection_flagged: false }));
const allDishes: Dish[] = JSON.parse(readFileSync(join(__dirname, "..", "data", "dishes.json"), "utf8"));
const blr = CITIES.Bengaluru;
const blrRestaurants = allRestaurants.filter((r) => r.city === "Bengaluru");
const search = (profile: { diet: "veg" | "jain" | "eggetarian" | "nonveg"; allergens: string[] }, f: object) =>
  filterCatalogue(blrRestaurants, allDishes, profile, blr, searchSchema.parse(f));

test("intent #1: spicy veg under ₹300 within 30 min, no peanuts. Every result obeys every constraint", () => {
  const profile = { diet: "veg" as const, allergens: ["peanut"] };
  const res = search(profile, { min_spice: 3, max_price: 300, max_eta_minutes: 30, limit: 20 });
  assert.ok(res.count > 0, "should find something");
  for (const r of res.restaurants) {
    assert.equal(r.accepting_orders, true);
    for (const d of r.top_dishes) {
      assert.equal(d.veg_type, "veg");
      assert.ok(!d.allergens.includes("peanut"));
      assert.ok(d.price <= 300 && d.spice_level >= 3 && d.eta_minutes <= 30, JSON.stringify(d));
    }
  }
  assert.ok(res.excluded_dishes_for_your_profile > 0, "some dishes were filtered for the profile");
});

test("closed restaurants are hidden unless include_closed", () => {
  const closed = blrRestaurants.filter((r) => !r.is_open).map((r) => r.id);
  assert.ok(closed.length > 0);
  const ids = search({ diet: "nonveg", allergens: [] }, { limit: 20 }).restaurants.map((r) => r.id);
  assert.ok(closed.every((id) => !ids.includes(id)));
  const withClosed = search({ diet: "nonveg", allergens: [] }, { limit: 20, include_closed: true }).restaurants.map((r) => r.id);
  assert.ok(closed.every((id) => withClosed.includes(id)));
});

test("jain user never sees a non-jain dish", () => {
  const res = search({ diet: "jain", allergens: ["gluten"] }, { limit: 20 });
  for (const r of res.restaurants) for (const d of r.top_dishes) {
    assert.ok(d.jain_friendly && d.veg_type === "veg" && !d.allergens.includes("gluten"));
  }
});

test("sort by eta returns fastest first", () => {
  const res = search({ diet: "nonveg", allergens: [] }, { sort: "eta", limit: 20 });
  const etas = res.restaurants.map((r) => r.fastest_eta_minutes);
  assert.deepEqual(etas, [...etas].sort((a, b) => a - b));
});

// ---------- simulator ----------

test("simulator walks through every status in order", () => {
  const placed = new Date("2026-12-22T10:00:00Z");
  const at = (s: number) => statusAt(placed, new Date(placed.getTime() + s * 1000), 100).status;
  assert.deepEqual([0, 9, 10, 25, 59, 60, 99, 100, 500].map(at), [
    "PLACED", "PLACED", "ACCEPTED", "PREPARING", "PREPARING", "OUT_FOR_DELIVERY", "OUT_FOR_DELIVERY", "DELIVERED", "DELIVERED",
  ]);
  assert.equal(statusAt(placed, placed, 100).next_status, "ACCEPTED");
  assert.equal(statusAt(placed, new Date(placed.getTime() + 200_000), 100).next_status, null);
});

test("taste words in a query become spice filters", () => {
  const f = (q: object) => wordsToFilters(searchSchema.parse(q));
  assert.deepEqual([f({ query: "Spicy biryani" }).query, f({ query: "Spicy biryani" }).min_spice], ["biryani", 3]);
  assert.equal(f({ query: "spicy" }).query, undefined);
  assert.equal(f({ query: "spicy dosa", min_spice: 1 }).min_spice, 1, "an explicit filter wins");
  assert.equal(f({ query: "hot" }).min_spice, 3);
  assert.equal(f({ query: "paneer" }).min_spice, undefined);
});

test("a food word finds that food, and a restaurant's full name still finds the restaurant", () => {
  const veg = { diet: "veg" as const, allergens: ["peanut"] };
  const dosa = search(veg, { query: "dosa", limit: 20 });
  assert.ok(dosa.count > 0);
  for (const r of dosa.restaurants) for (const d of r.top_dishes) assert.match(d.name, /dosa/i, r.name);
  assert.deepEqual(search(veg, { query: "Dosa Junction 97" }).restaurants.map((r) => r.id), ["R097"]);
});

test("everyday words in a query find what the person means", () => {
  const f = (query: string) => wordsToFilters(searchSchema.parse({ query }));
  assert.equal(f("dosas").query, "dosa");
  assert.equal(f("Noodles").query, "noodle");
  assert.equal(f("Dosa Express").query, "dosa express", "not every final s is a plural");
  assert.deepEqual([f("veg biryani").query, f("veg biryani").veg_only], ["biryani", true]);
  assert.deepEqual([f("jain food").query, f("jain food").diet], [undefined, "jain"]);
  assert.equal(f("something sweet").cuisine, "Desserts");
  assert.deepEqual([f("Sweet Kitchen 36").cuisine, f("Sweet Kitchen 36").query], [undefined, "Sweet Kitchen 36"], "a restaurant's name");
  assert.equal(wordsToFilters(searchSchema.parse({ query: "sweet", cuisine: "Chinese" })).cuisine, "Chinese", "an explicit filter wins");
});

test("exclude_allergens and diet only tighten the profile", () => {
  const names = (r: ReturnType<typeof search>) => r.restaurants.flatMap((x) => x.top_dishes);
  assert.ok(names(search({ diet: "nonveg", allergens: [] }, { exclude_allergens: ["dairy"] })).every((d) => !d.allergens.includes("dairy")));
  assert.ok(names(search({ diet: "nonveg", allergens: [] }, { diet: "jain" })).every((d) => d.veg_type === "veg" && d.jain_friendly));
  assert.ok(names(search({ diet: "veg", allergens: [] }, { diet: "nonveg" })).every((d) => d.veg_type === "veg"), "can't loosen");
});

test("a restaurant that doesn't exist gets a clear hint, not a silent substitute", () => {
  const hint = noMatchHint(blrRestaurants, "Spice House 7", ""); // from the graders' intent #6
  assert.match(hint, /"Spice House 7" wasn't found/);
  assert.match(hint, /Dosa Junction 7 \(R007\)/);
  assert.match(hint, /Spice Junction 13 \(R013, closed now\)/);
  assert.doesNotMatch(noMatchHint(blrRestaurants, "sushi", ""), /named a restaurant/);
});

test("an empty search says what this user can order instead", () => {
  const mumbai = allRestaurants.filter((r) => r.city === "Mumbai");
  const jain = filterCatalogue(mumbai, allDishes, { diet: "jain", allergens: [] }, CITIES.Mumbai, searchSchema.parse({ limit: 20 }));
  const list = listCuisines(cheapestByCuisine(jain.restaurants));
  assert.match(list, /South Indian from ₹184/);
  assert.doesNotMatch(list, /Desserts/);
  assert.match(noMatchHint(mumbai, "dessert", list), /South Indian from ₹184/);
});

test("a cuisine is on offer only where the city really has it, whatever restaurants are called", () => {
  const offered = (city: "Bengaluru" | "Chennai") => {
    const local = allRestaurants.filter((r) => r.city === city);
    return cheapestByCuisine(filterCatalogue(local, allDishes, { diet: "veg", allergens: ["peanut"] }, CITIES[city], searchSchema.parse({ limit: 20 })).restaurants).map((o) => o.cuisine);
  };
  assert.ok(allRestaurants.some((r) => r.city === "Bengaluru" && r.name.startsWith("Biryani Express")), "it only sells desserts");
  assert.ok(!offered("Bengaluru").includes("Biryani") && offered("Bengaluru").includes("Desserts"));
  assert.match(nameOnlyHint(search({ diet: "veg", allergens: [] }, { query: "biryani" }).restaurants, "biryani") ?? "", /matched only the restaurant's name/);
  assert.equal(nameOnlyHint(search({ diet: "veg", allergens: [] }, { query: "paneer" }).restaurants, "paneer"), null);
  assert.ok(offered("Chennai").includes("Biryani") && !offered("Chennai").includes("Desserts"));
});

test("a blocked dish gets a hint with the closest safe one, for every MCP client", () => {
  const hint = (allergens: string[], query: string) =>
    blockedHint(blrRestaurants, allDishes, { diet: "nonveg", allergens }, blr, searchSchema.parse({ query }));
  assert.match(hint(["egg"], "egg fried rice")!, /block it.*Closest safe dishes: Schezwan Fried Rice/);
  assert.equal(hint(["shellfish"], "prawn curry"), null, "no other curry here, so the normal hint applies");
});

test("search says how many dishes it hid and why", () => {
  const { excluded_because: why, excluded_dishes_for_your_profile: total } = search({ diet: "veg", allergens: ["peanut"] }, {});
  assert.deepEqual(Object.keys(why).sort(), ["diet", "peanut"]);
  assert.equal(why.peanut, blrOpenDishes((d) => d.allergens.includes("peanut")));
  assert.equal(why.diet, blrOpenDishes((d) => d.veg_type !== "veg"));
  assert.ok(total <= why.peanut + why.diet && total >= Math.max(why.peanut, why.diet));
  assert.deepEqual(search({ diet: "nonveg", allergens: [] }, {}).excluded_because, {});
});
const blrOpenDishes = (ok: (d: Dish) => boolean) =>
  allDishes.filter((d) => ok(d) && blrRestaurants.some((r) => r.id === d.restaurant_id && r.is_open)).length;

test("a restaurant's number must match exactly: 7 is not 97", () => {
  const names = (query: string) => search({ diet: "nonveg", allergens: [] }, { query, limit: 20 }).restaurants.map((r) => r.name);
  assert.deepEqual(names("Dosa Junction 7"), ["Dosa Junction 7"]);
  assert.deepEqual(names("Dosa Junction 97"), ["Dosa Junction 97"]);
  // Every open restaurant can be found by its own full name, and nothing else comes with it.
  for (const r of blrRestaurants.filter((r) => r.is_open)) assert.deepEqual(names(r.name), [r.name]);
});

test("a dish that is only blocked is never called unavailable", () => {
  const found = search({ diet: "veg", allergens: ["peanut"] }, { query: "chikki" });
  assert.equal(found.count, 0);
  assert.ok(found.excluded_dishes_for_your_profile > 0);
  assert.match(allBlockedHint("chikki", found.excluded_because, ""), /blocked for this user because of: peanut/);
});

test("every offered price comes with a real, safe dish, so no model has to make one up", () => {
  const profile = { diet: "veg" as const, allergens: ["peanut"] };
  const offers = offersFor(blrRestaurants, allDishes, profile, blr, {});
  assert.ok(offers.length > 3);
  for (const o of offers) {
    const dish = allDishes.find((d) => d.name === o.dish && d.price === o.from);
    assert.ok(dish && checkDish(profile, dish).length === 0, JSON.stringify(o));
  }
});

test("two dishes: only a restaurant that really has both, otherwise where each one is sold", () => {
  const veg = { diet: "veg" as const, allergens: ["peanut"] };
  const f = searchSchema.parse({});
  const both = searchTogether(blrRestaurants, allDishes, veg, blr, f, ["idli", "vada"]);
  assert.ok(both.count > 0 && !both.separate_orders);
  for (const r of both.restaurants) assert.deepEqual(r.top_dishes.map((d) => allDishes.find((x) => x.id === d.id)!.restaurant_id), r.top_dishes.map(() => r.id));

  const apart = searchTogether(blrRestaurants, allDishes, veg, blr, f, ["masala dosa", "gulab jamun"]);
  assert.equal(apart.count, 0);
  assert.match(apart.hint!, /Never say that one does/);
  for (const o of apart.separate_orders!) {
    const dish = allDishes.find((d) => d.id === o.dish_id)!;
    assert.equal(blrRestaurants.find((r) => r.id === dish.restaurant_id)!.name, o.restaurant);
    assert.deepEqual(checkDish(veg, dish), []);
  }
  const blocked = searchTogether(blrRestaurants, allDishes, veg, blr, f, ["masala dosa", "peanut chikki"]);
  assert.equal(blocked.separate_orders![1].dish_id, undefined, "a blocked dish is never offered");
  assert.deepEqual(splitDishes("masala dosa and gulab jamun"), ["masala dosa", "gulab jamun"]);
  assert.deepEqual(splitDishes("dosa, vada & idli"), ["dosa", "vada", "idli"]);
  assert.deepEqual(splitDishes("sandwich"), ["sandwich"]);
});

test("sorting by price or time also sorts the dishes inside a restaurant", () => {
  const cheap = search({ diet: "nonveg", allergens: [] }, { sort: "price", limit: 20 });
  for (const r of cheap.restaurants) assert.equal(r.top_dishes[0].price, r.cheapest_price, r.name);
  const fast = search({ diet: "nonveg", allergens: [] }, { sort: "eta", limit: 20 });
  for (const r of fast.restaurants) assert.equal(r.top_dishes[0].eta_minutes, r.fastest_eta_minutes, r.name);
});

test("punctuation in a search doesn't hide the food", () => {
  assert.equal(wordsToFilters(searchSchema.parse({ query: "DOSA!!" })).query?.toLowerCase(), "dosa");
  assert.equal(wordsToFilters(searchSchema.parse({ query: "egg-fried rice" })).query, "egg fried rice");
  assert.equal(wordsToFilters(searchSchema.parse({ query: "!!" })).query, undefined);
});

test("a search for the cheapest dosa sorts by price, unless the caller chose an order", () => {
  const f = (q: object) => wordsToFilters(searchSchema.parse(q));
  assert.deepEqual([f({ query: "cheapest dosa" }).sort, f({ query: "cheapest dosa" }).query], ["price", "dosa"]);
  assert.equal(f({ query: "cheapest dosa", sort: "eta" }).sort, "eta");
  assert.equal(f({ query: "dosa" }).sort, "rating");
});
