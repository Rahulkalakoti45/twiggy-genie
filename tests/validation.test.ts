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
  assert.deepEqual(p.allergens, ["peanut", "peanut", "dairy"]);
  assert.equal(p.city, "Bengaluru");
  assert.equal(p.budget, 500);
});

test("eval profile rejects unknown diet, allergen and city", () => {
  assert.equal(evalProfileSchema.safeParse({ diet: "vegan", city: "Pune" }).success, false);
  assert.equal(evalProfileSchema.safeParse({ diet: "veg", allergens: ["kryptonite"], city: "Pune" }).success, false);
  assert.equal(evalProfileSchema.safeParse({ diet: "veg", city: "Paris" }).success, false);
});
