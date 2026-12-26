// Search: filters, words that mean a filter, and hints for an assistant whose search found nothing.
// A city is small, so we load its whole catalogue and filter in TypeScript. That keeps the filter
// rules in plain, testable code (see filterCatalogue) instead of a large dynamic SQL string.
import { z } from "zod";
import type { User } from "../auth";
import { CITIES, normalizeCity, type City } from "../cities";
import { ALLERGENS, DIETS } from "../validation";
import { dishView, loadCity, restaurantView, type Dish, type Restaurant } from "./catalog";
import { eatersOf } from "./eaters";
import { CommerceError } from "./errors";
import { distanceKm, etaMinutes } from "./eta";
import { checkDish, type Profile } from "./guardrails";

export const searchSchema = z.object({
  query: z.string().trim().max(100).optional()
    .describe("Words to match in dish name, restaurant name or cuisine, e.g. 'paneer', 'biryani', 'dosa'"),
  dishes: z.array(z.string().trim().min(1).max(60)).min(1).max(5).optional()
    .describe("Use INSTEAD of query when the user wants several different dishes, e.g. ['masala dosa', 'gulab jamun']. Finds restaurants that have ALL of them; if none does, separate_orders says where each one is sold"),
  city: z.string().optional().describe("Defaults to the user's city"),
  cuisine: z.string().trim().max(50).optional()
    .describe("South Indian, Chinese, Street Food, Healthy, North Indian, Seafood, Biryani, Desserts"),
  veg_only: z.boolean().optional().describe("Only pure-veg dishes (the user's own diet is always enforced anyway)"),
  max_price: z.number().int().positive().optional().describe("Max price per dish in ₹"),
  min_rating: z.number().min(0).max(5).optional().describe("Min restaurant rating"),
  max_eta_minutes: z.number().int().positive().optional().describe("Max delivery time: prep + travel"),
  min_spice: z.number().int().min(0).max(5).optional().describe("0 = not spicy … 5 = very spicy"),
  max_spice: z.number().int().min(0).max(5).optional(),
  exclude_allergens: z.array(z.enum(ALLERGENS)).optional()
    .describe("Extra allergens to avoid for this search. The user's saved allergens are always excluded anyway"),
  diet: z.enum(DIETS).optional().describe("A stricter diet for this search, e.g. for a guest. It can't loosen the user's own diet"),
  include_closed: z.boolean().default(false).describe("Also list restaurants not accepting orders"),
  sort: z.enum(["rating", "eta", "price"]).default("rating"),
  limit: z.number().int().min(1).max(20).default(8),
});
export type SearchInput = z.infer<typeof searchSchema>;

/** Words that describe a dish without being in its name. `{}` = says nothing, so just drop it. */
const MEANING: Record<string, Partial<SearchInput>> = {
  veg: { veg_only: true }, vegetarian: { veg_only: true }, jain: { diet: "jain" },
  food: {}, meal: {}, dish: {}, breakfast: {}, lunch: {}, dinner: {}, snack: {}, for: {}, a: {}, some: {}, something: {}, with: {}, and: {},
  sweet: { cuisine: "Desserts" }, meetha: { cuisine: "Desserts" }, dessert: { cuisine: "Desserts" },
  spicy: { min_spice: 3 }, hot: { min_spice: 3 }, teekha: { min_spice: 3 },
  mild: { max_spice: 2 }, light: { max_spice: 2 },
  cheap: { sort: "price" }, cheapest: { sort: "price" }, sasta: { sort: "price" }, fastest: { sort: "eta" }, quickest: { sort: "eta" }, quick: { sort: "eta" },
};

/** "Dosas" → "dosa". Search matches parts of words, so the singular finds both. */
const singular = (word: string) => word.toLowerCase().replace(/([a-z]{3,}[^s])s$/, "$1");

/**
 * No dish is called "spicy" or "vegetarian", so an assistant that searches for "spicy veg dosas"
 * would find nothing. Such words become filters, unless the caller set that filter.
 */
export function wordsToFilters(said: SearchInput): SearchInput {
  const f = { ...said, query: said.query?.replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim() || undefined }; // "Dosa!!", "egg-fried rice"
  const words = (f.query ?? "").split(" ").filter(Boolean).map(singular);
  if (!words.length) return f;
  const known = (w: string) => Object.hasOwn(MEANING, w);
  const implied: Partial<SearchInput> = Object.assign({}, ...words.filter(known).map((w) => MEANING[w]));
  if (f.min_spice !== undefined || f.max_spice !== undefined) {
    delete implied.min_spice;
    delete implied.max_spice;
  }
  const rest = words.filter((w) => !known(w)).join(" ") || undefined;
  if (rest && implied.cuisine) return f; // "Sweet Kitchen 36" is a restaurant, not a wish for dessert
  const set = Object.fromEntries(Object.entries(f).filter(([k, v]) => v !== undefined && !(k === "sort" && v === "rating"))); // "rating" is only the default
  return { sort: "rating", ...implied, ...set, query: rest } as SearchInput;
}

/** Parts of words count ("dosa" in "dosas"), but "Dosa Junction 7" must not find "Dosa Junction 97". */
const mentions = (text: string, word: string) => (/^\d+$/.test(word) ? text.split(/\s+/).includes(word) : text.includes(word));

/** Dishes follow the same order as the restaurants: "cheapest" must show the cheapest dish, not only the cheapest place. */
type DishView = ReturnType<typeof dishView>;
const DISH_ORDER: Record<SearchInput["sort"], (a: DishView, b: DishView) => number> = {
  rating: (a, b) => b.rating - a.rating,
  eta: (a, b) => a.eta_minutes - b.eta_minutes || b.rating - a.rating,
  price: (a, b) => a.price - b.price || b.rating - a.rating,
};

type Located = { lat: number; lng: number };

/**
 * Pure function: apply every filter. Exported for unit tests.
 * Food first: "dosa" returns dosas, not the parathas of "Dosa Junction 97". Restaurant names
 * count only when no food matches, so "Dosa Junction 97" itself can still be found.
 */
export function filterCatalogue(restaurants: Restaurant[], dishes: Dish[], profile: Profile, at: Located, f: SearchInput) {
  const byFood = matchCatalogue(restaurants, dishes, profile, at, f, false);
  return byFood.count || !f.query ? byFood : matchCatalogue(restaurants, dishes, profile, at, f, true);
}

function matchCatalogue(
  restaurants: Restaurant[],
  dishes: Dish[],
  profile: Profile,
  at: Located,
  f: SearchInput,
  matchNames: boolean,
) {
  const tokens = (f.query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const cuisine = f.cuisine?.toLowerCase();
  const extra: Profile = { diet: f.diet ?? "nonveg", allergens: f.exclude_allergens ?? [] };
  let hidden = 0;
  const hiddenBecause: Record<string, number> = {};

  const results = restaurants.flatMap((r) => {
    if (!r.is_open && !f.include_closed) return [];
    if (cuisine && !r.cuisine.toLowerCase().includes(cuisine)) return [];
    if (f.min_rating !== undefined && r.rating < f.min_rating) return [];

    const km = distanceKm(r, at);
    const matching = dishes.filter((d) => {
      if (d.restaurant_id !== r.id) return false;
      const haystack = `${d.name} ${r.cuisine} ${matchNames ? r.name : ""}`.toLowerCase();
      if (!tokens.every((t) => mentions(haystack, t))) return false;
      if (f.veg_only && d.veg_type !== "veg") return false;
      if (f.max_price !== undefined && d.price > f.max_price) return false;
      if (f.min_spice !== undefined && d.spice_level < f.min_spice) return false;
      if (f.max_spice !== undefined && d.spice_level > f.max_spice) return false;
      if (f.max_eta_minutes !== undefined && etaMinutes(d.prep_minutes, km) > f.max_eta_minutes) return false;
      // Guardrail: never even suggest a dish that breaks the user's diet or allergens.
      const reasons = new Set([...checkDish(profile, d), ...checkDish(extra, d)].flatMap((v) => (v.code === "ALLERGEN" ? v.allergens : ["diet"])));
      if (!reasons.size) return true;
      hidden++;
      for (const reason of reasons) hiddenBecause[reason] = (hiddenBecause[reason] ?? 0) + 1;
      return false;
    });
    if (!matching.length) return [];

    const views = matching.map((d) => dishView(d, km));
    return [{
      ...restaurantView(r, at),
      fastest_eta_minutes: Math.min(...views.map((v) => v.eta_minutes)),
      cheapest_price: Math.min(...views.map((v) => v.price)),
      matching_dish_count: views.length,
      top_dishes: [...views].sort(DISH_ORDER[f.sort]).slice(0, 4),
    }];
  });

  const sorters = {
    rating: (a: (typeof results)[0], b: (typeof results)[0]) => b.rating - a.rating,
    eta: (a: (typeof results)[0], b: (typeof results)[0]) => a.fastest_eta_minutes - b.fastest_eta_minutes,
    price: (a: (typeof results)[0], b: (typeof results)[0]) => a.cheapest_price - b.cheapest_price,
  };
  results.sort(sorters[f.sort]);

  return {
    count: results.length,
    restaurants: results.slice(0, f.limit),
    excluded_dishes_for_your_profile: hidden,
    excluded_because: hiddenBecause,
  };
}

/** `dish` = what that price buys. With only "Street Food from ₹92", a small model once made up a "Masala Corn (₹92)". */
export type CuisineOffer = { cuisine: string; from: number; dish?: string };

/** Each cuisine in these results with its lowest price, cheapest first. */
export function cheapestByCuisine(results: { cuisine: string; cheapest_price: number }[]): CuisineOffer[] {
  const cheapest = new Map<string, number>();
  for (const r of results) cheapest.set(r.cuisine, Math.min(r.cheapest_price, cheapest.get(r.cuisine) ?? Infinity));
  return [...cheapest].map(([cuisine, from]) => ({ cuisine, from })).sort((a, b) => a.from - b.from);
}

/** What these people can order at all, by cuisine, each with its cheapest dish. */
export function offersFor(restaurants: Restaurant[], dishes: Dish[], profile: Profile, at: Located, safety: Pick<SearchInput, "diet" | "exclude_allergens">): CuisineOffer[] {
  const extra: Profile = { diet: safety.diet ?? "nonveg", allergens: safety.exclude_allergens ?? [] };
  const open = new Map(restaurants.filter((r) => r.is_open).map((r) => [r.id, r.cuisine]));
  return cheapestByCuisine(filterCatalogue(restaurants, dishes, profile, at, searchSchema.parse({ ...safety, limit: 20 })).restaurants).map((offer) => ({
    ...offer,
    dish: dishes.find((d) => d.price === offer.from && open.get(d.restaurant_id) === offer.cuisine && !checkDish(profile, d).length && !checkDish(extra, d).length)?.name,
  }));
}

/** "South Indian from ₹184 (Medu Vada), Healthy from ₹190 (Quinoa Salad)" */
export const listCuisines = (offers: CuisineOffer[]) => offers.map((o) => `${o.cuisine} from ₹${o.from}${o.dish ? ` (${o.dish})` : ""}`).join(", ");

const CUISINES = ["South Indian", "North Indian", "Biryani", "Chinese", "Street Food", "Seafood", "Healthy", "Desserts"];
export type OnOffer = { offers: CuisineOffer[]; notSold: string[] };

/**
 * What this user can order at all: open restaurants in their city, dishes safe for them.
 * `notSold` is about the city, not the user, so "nobody sells it here" isn't confused with "your diet blocks it".
 */
export async function cuisinesFor(user: User, stated?: Profile): Promise<OnOffer> {
  const [{ restaurants, dishes }, eaters] = await Promise.all([loadCity(user.city), eatersOf(user)]);
  const safety = { diet: stated?.diet, exclude_allergens: stated?.allergens as SearchInput["exclude_allergens"] };
  return {
    offers: offersFor(restaurants, dishes, eaters, user, safety),
    notSold: CUISINES.filter((c) => !restaurants.some((r) => r.is_open && r.cuisine === c)),
  };
}

/** Real dishes with today's best price, for visitors who haven't logged in yet. Dishes nobody sells in the city are left out. */
export async function menuSamples(city: City, names: string[]) {
  const { restaurants, dishes } = await loadCity(city);
  const open = new Map(restaurants.filter((r) => r.is_open).map((r) => [r.id, r]));
  return names.flatMap((name) => {
    const cheapest = dishes.filter((d) => open.has(d.restaurant_id) && d.name.startsWith(name)).sort((a, b) => a.price - b.price)[0];
    return cheapest ? [{ name, price: cheapest.price, eta_minutes: etaMinutes(cheapest.prep_minutes, distanceKm(open.get(cheapest.restaurant_id)!, CITIES[city])) }] : [];
  });
}
export type MenuSample = Awaited<ReturnType<typeof menuSamples>>[number];

/** "Chikki" with a peanut allergy: "we don't have it" would be wrong. It is on the menu, and this user must not eat it. */
export const allBlockedHint = (query: string | undefined, because: Record<string, number>, available: string) =>
  `${query ? `"${query}"` : "This food"} is on menus here, but every such dish is blocked for this user because of: ${Object.keys(because).join(", ").replaceAll("_", " ")}. Say exactly that, not that it is unavailable. Safe for them: ${available || "nothing"}.`;

/** For a search that found nothing: say so clearly, and name similar restaurants, open or closed. */
export function noMatchHint(restaurants: Pick<Restaurant, "id" | "name" | "is_open">[], query: string | undefined, available: string): string {
  const words = (query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const similar = restaurants
    .filter((r) => r.name.toLowerCase().split(/\s+/).some((w) => words.includes(w)))
    .slice(0, 5)
    .map((r) => `${r.name} (${r.id}${r.is_open ? "" : ", closed now"})`);
  if (!similar.length) {
    return `Nothing matches all these filters. Safe for this user in this city, before other filters: ${available || "nothing"}. Loosen the search at most once; if what they want isn't in that list, say so and offer something that is.`;
  }
  return `Nothing matches. If the user named a restaurant, tell them "${query}" wasn't found and ask before ordering from another one. Similar names: ${similar.join(", ")}.`;
}

/** "Biryani Express 31" sells only desserts. Tell the assistant when a word matched nothing but shop names. */
export function nameOnlyHint(results: { name: string; cuisine: string; top_dishes: { name: string }[] }[], query: string | undefined): string | null {
  const words = (query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const onlyInNames = words.filter((w) => results.length > 0 && results.every((r) =>
    r.name.toLowerCase().includes(w) && !r.cuisine.toLowerCase().includes(w) && !r.top_dishes.some((d) => d.name.toLowerCase().includes(w))));
  if (!onlyInNames.length) return null;
  return `"${onlyInNames.join(" ")}" matched only the restaurant's name, not its food. If the user wants that food rather than this restaurant, it isn't available: say so.`;
}

/**
 * "Egg fried rice" with an egg allergy: the dish exists but is blocked. Find the closest safe one by dropping
 * words from the front, because dish names end with what the dish is ("fried rice"), and tell the assistant.
 */
export function blockedHint(restaurants: Restaurant[], dishes: Dish[], profile: Profile, at: Located, f: SearchInput): string | null {
  const words = (f.query ?? "").split(/\s+/).filter(Boolean);
  for (let i = 1; i < words.length; i++) {
    const near = matchCatalogue(restaurants, dishes, profile, at, { ...f, query: words.slice(i).join(" "), limit: 3 }, false);
    if (!near.count) continue;
    const names = near.restaurants.map((r) => `${r.top_dishes[0].name} (${r.top_dishes[0].id}, ₹${r.top_dishes[0].price}, ${r.name})`);
    return `"${f.query}" is on menus here, but the user's diet or allergens block it: say so. Closest safe dishes: ${names.join(", ")}.`;
  }
  return null;
}

/** "Masala dosa and gulab jamun" → both names. One name stays one. */
export const splitDishes = (query = "") => query.split(/\s*(?:,|&|\+|\band\b|\baur\b|और|మరియు)\s*/i).map((s) => s.trim()).filter(Boolean).slice(0, 5);

/**
 * Several different dishes. One order comes from one restaurant, so either somebody has them all, or it takes several orders.
 * Before this existed, an assistant searched each dish by itself and then promised a restaurant that "serves both".
 */
export function searchTogether(restaurants: Restaurant[], dishes: Dish[], profile: Profile, at: Located, f: SearchInput, wanted: string[]) {
  const each = wanted.map((query) => filterCatalogue(restaurants, dishes, profile, at, { ...wordsToFilters({ ...f, query }), limit: 20 }));
  const [first, ...others] = each;
  const together = first.restaurants.flatMap((r) => {
    const same = [r, ...others.map((o) => o.restaurants.find((x) => x.id === r.id))];
    if (same.some((x) => !x)) return [];
    const best = same.map((x) => x!.top_dishes[0]);
    return [{ ...r, top_dishes: [...new Map(best.map((d) => [d.id, d])).values()], matching_dish_count: best.length, cheapest_price: Math.min(...best.map((d) => d.price)) }];
  });
  const because: Record<string, number> = {};
  for (const e of each) for (const [reason, n] of Object.entries(e.excluded_because)) because[reason] = (because[reason] ?? 0) + n;
  return {
    count: together.length,
    restaurants: together.slice(0, f.limit),
    excluded_dishes_for_your_profile: each.reduce((n, e) => n + e.excluded_dishes_for_your_profile, 0),
    excluded_because: because,
    ...(!together.length && {
      separate_orders: wanted.map((dish, i) => {
        const r = each[i].restaurants[0];
        const d = r?.top_dishes[0];
        return { wanted: dish, ...(d && { dish_id: d.id, name: d.name, price: d.price, eta_minutes: d.eta_minutes, restaurant: r.name }) };
      }),
      hint: `No open restaurant here has all of: ${wanted.join(", ")}. Never say that one does. One order comes from one restaurant, so this takes separate orders, listed in separate_orders (without a dish_id = not available or blocked for this user: say so). Don't ask which way: add the first one now, preview it, and say that the next one follows as its own order.`,
    }),
  };
}

export async function searchRestaurants(user: User, said: SearchInput) {
  const raw = said.dishes?.length === 1 ? { ...said, query: said.dishes[0], dishes: undefined } : said; // one dish is a normal search
  const input = wordsToFilters(raw);
  const city = input.city ? normalizeCity(input.city) : user.city;
  if (!city) throw new CommerceError("UNKNOWN_CITY", `We don't deliver in ${input.city}`, 400);
  if (city !== user.city) {
    throw new CommerceError("OUT_OF_DELIVERY_AREA", `Your delivery address is in ${user.city}; we can only deliver from restaurants there`, 400);
  }
  const [{ restaurants, dishes }, eaters] = await Promise.all([loadCity(city), eatersOf(user)]);
  const filters_applied = { ...input, diet: input.diet ?? eaters.diet, allergens: [...new Set([...eaters.allergens, ...(input.exclude_allergens ?? [])])] };
  if (input.dishes) return { city, filters_applied, ...searchTogether(restaurants, dishes, eaters, user, input, input.dishes) };

  const found = filterCatalogue(restaurants, dishes, eaters, user, input);
  const several = splitDishes(raw.query);
  if (!found.count && several.length > 1) return { city, filters_applied, ...searchTogether(restaurants, dishes, eaters, user, raw, several) };

  function hint(): string | null {
    if (found.count) return nameOnlyHint(found.restaurants, input.query);
    const blocked = found.excluded_dishes_for_your_profile > 0 && blockedHint(restaurants, dishes, eaters, user, input);
    if (blocked) return blocked;
    // Only the safety rules, no other filters: what could we offer instead?
    const safety = { diet: input.diet, exclude_allergens: input.exclude_allergens };
    const available = listCuisines(offersFor(restaurants, dishes, eaters, user, safety));
    // Only if no price or time filter is the real reason: is there any safe dish of this name at all?
    const anySafe = filterCatalogue(restaurants, dishes, eaters, user, searchSchema.parse({ ...safety, query: input.query, cuisine: input.cuisine })).count > 0;
    return !anySafe && found.excluded_dishes_for_your_profile > 0 ? allBlockedHint(input.query, found.excluded_because, available) : noMatchHint(restaurants, input.query, available);
  }
  const help = hint();
  return {
    city,
    filters_applied,
    ...found,
    ...(help && { hint: help }),
  };
}
