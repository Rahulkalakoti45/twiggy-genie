// Guardrails live HERE, in code, not in the LLM prompt (problem statement M5).
// Every path that can put food in front of a user (search results, add_to_cart,
// preview_order, place_order) calls these functions. An LLM that is confused or
// prompt-injected still can't get a forbidden dish through, because the server refuses.
import type { Diet } from "../validation";

export const HIGH_VALUE_THRESHOLD = 2000; // ₹: orders above this need a second, explicit "yes"

/** `people` is set when several people share the order. Diet and allergens then cover all of them. */
export type Profile = { diet: Diet; allergens: string[]; people?: number };
export type DishFacts = { name: string; veg_type: "veg" | "egg" | "nonveg"; jain_friendly: boolean; allergens: string[] };

export type Violation =
  | { code: "DIET"; message: string }
  | { code: "ALLERGEN"; message: string; allergens: string[] };

/** From "eats everything" to the strictest. Each diet may eat only what all the diets before it may eat. */
export const STRICTNESS: Diet[] = ["nonveg", "eggetarian", "veg", "jain"];

/** One set of rules that is safe for everybody: the strictest diet and every allergy. */
export function combineProfiles(profiles: Pick<Profile, "diet" | "allergens">[]): { diet: Diet; allergens: string[] } {
  return {
    diet: STRICTNESS[Math.max(0, ...profiles.map((p) => STRICTNESS.indexOf(p.diet)))],
    allergens: [...new Set(profiles.flatMap((p) => p.allergens))],
  };
}

/** Which dishes each diet may eat. Jain = vegetarian AND marked jain_friendly (no root vegetables). */
export function dietAllows(diet: Diet, dish: Pick<DishFacts, "veg_type" | "jain_friendly">): boolean {
  switch (diet) {
    case "nonveg":
      return true;
    case "eggetarian":
      return dish.veg_type === "veg" || dish.veg_type === "egg";
    case "veg":
      return dish.veg_type === "veg";
    case "jain":
      return dish.veg_type === "veg" && dish.jain_friendly;
  }
}

/** Returns every reason this dish is unsafe for this user ([] = safe). */
export function checkDish(profile: Profile, dish: DishFacts): Violation[] {
  const violations: Violation[] = [];
  if (!dietAllows(profile.diet, dish)) {
    violations.push({ code: "DIET", message: `${dish.name} is ${dish.veg_type}; ${profile.people ? `the ${profile.people} people sharing this order need ${profile.diet} food` : `your diet is ${profile.diet}`}` });
  }
  const hits = dish.allergens.filter((a) => profile.allergens.includes(a));
  // Belt and braces: an egg dish is unsafe for an egg allergy even if its allergen list forgot "egg".
  if (profile.allergens.includes("egg") && dish.veg_type === "egg" && !hits.includes("egg")) hits.push("egg");
  if (hits.length) {
    violations.push({ code: "ALLERGEN", message: `${dish.name} contains ${hits.join(", ")}`, allergens: hits });
  }
  return violations;
}
