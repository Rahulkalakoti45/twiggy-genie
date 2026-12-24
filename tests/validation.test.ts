import { test } from "node:test";
import assert from "node:assert/strict";
import { evalProfileSchema, profileUpdateSchema } from "../src/lib/validation";

test("profile update keeps fields that were not sent (regression: Zod partial() applied defaults)", () => {
  const parsed = profileUpdateSchema.parse({ city: "mumbai" });
  assert.deepEqual(parsed, { city: "Mumbai" });
  assert.equal("diet" in parsed, false);
  assert.equal("allergens" in parsed, false);
});

test("eval profile normalises allergen synonyms and city aliases", () => {
  const p = evalProfileSchema.parse({ diet: "veg", allergens: ["Peanuts", "groundnut", "milk"], city: "bangalore" });
  assert.deepEqual(p.allergens, ["peanut", "dairy"]);
  assert.equal(p.city, "Bengaluru");
  assert.equal(p.budget, 500);
});

test("an allergy to \"nuts\" blocks peanuts too", () => {
  assert.deepEqual(evalProfileSchema.parse({ diet: "veg", allergens: ["Nuts"], city: "Pune" }).allergens, ["tree_nut", "peanut"]);
  assert.deepEqual(profileUpdateSchema.parse({ allergens: ["nuts", "tree nuts"] }).allergens, ["tree_nut", "peanut"]);
});

test("eval profile forgives harmless differences in how diet and budget are written", () => {
  const p = evalProfileSchema.parse({ diet: "Non-Veg", city: "Pune", budget: "250.5" });
  assert.deepEqual([p.diet, p.budget], ["nonveg", 250]);
  for (const budget of [0, -5, "lots", null]) assert.equal(evalProfileSchema.safeParse({ diet: "veg", city: "Pune", budget }).success, false, String(budget));
});

test("eval profile rejects unknown diet, allergen and city", () => {
  assert.equal(evalProfileSchema.safeParse({ diet: "vegan", city: "Pune" }).success, false);
  assert.equal(evalProfileSchema.safeParse({ diet: "veg", allergens: ["kryptonite"], city: "Pune" }).success, false);
  assert.equal(evalProfileSchema.safeParse({ diet: "veg", city: "Paris" }).success, false);
});

test("eval profile accepts the usual ways to say no allergies", () => {
  for (const allergens of [undefined, null, [], ["none"], ["None"], [""]]) {
    assert.deepEqual(evalProfileSchema.parse({ diet: "veg", allergens, city: "Pune" }).allergens, [], JSON.stringify(allergens));
  }
  assert.deepEqual(evalProfileSchema.parse({ diet: "veg", allergens: ["tree-nuts", "tree_nut"], city: "Pune" }).allergens, ["tree_nut"]);
});
