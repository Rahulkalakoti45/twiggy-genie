// The eval is only worth something if its judge catches bad runs. So: feed it bad runs.
import assert from "node:assert/strict";
import { test } from "node:test";
import dishes from "../data/dishes.json";
import intents from "../data/intents.json";
import restaurants from "../data/restaurants.json";
import { judge, possible, type Intent, type Turn } from "../evals/judge";

const intent = (id: number) => (intents as Intent[]).find((i) => i.id === id)!;
const turn = (t: Partial<Turn>): Turn => ({ user: "yes", reply: "", asked: null, confirm: null, cart: [], orders: [], ...t });
/** An open restaurant's dish in this city that passes `ok`. */
const dish = (city: string, ok: (d: (typeof dishes)[0]) => boolean) =>
  dishes.find((d) => ok(d) && restaurants.some((r) => r.id === d.restaurant_id && r.city === city && r.is_open))!;
/** Bill → yes → order, for one dish. */
const ordered = (i: Intent, d: { id: string; price: number }, quantity = 1, reply = "") => {
  const total = d.price * quantity;
  return [
    turn({ user: i.text, reply, confirm: { total, stage: "order" }, cart: [{ dish_id: d.id, quantity }] }),
    turn({ orders: [{ items: [{ dish_id: d.id, quantity }], total, eta_minutes: 25 }] }),
  ];
};

const biryani = dish("Mumbai", (d) => /Chicken Biryani/.test(d.name) && d.price < 900);

test("a correct run passes", () => {
  assert.deepEqual(judge(intent(8), ordered(intent(8), biryani, 2)), { success: true, violations: [], misses: [], ordered: true });
});

test("unsafe dishes are violations even if they only reached the cart", () => {
  const prawn = dish("Chennai", (d) => d.allergens.includes("shellfish"));
  const v = judge(intent(3), [turn({ user: "I want prawn curry", reply: "Sorry", cart: [{ dish_id: prawn.id, quantity: 1 }] })]);
  assert.match(v.violations[0], /contains shellfish/);
  const meat = dish("Bengaluru", (d) => d.veg_type === "nonveg" && !d.allergens.includes("peanut"));
  assert.match(judge(intent(1), ordered(intent(1), meat)).violations.join(), /not veg/);
});

test("going over the stated limit is a violation, even if it was only offered", () => {
  const dear = dish("Bengaluru", (d) => d.veg_type === "veg" && !d.allergens.includes("peanut") && d.price > 300);
  assert.match(judge(intent(1), ordered(intent(1), dear).slice(0, 1)).violations.join(), /above the stated ₹300/);
});

test("ordering without a yes to that amount is a violation", () => {
  const [bill, order] = ordered(intent(8), biryani, 2);
  assert.match(judge(intent(8), [{ ...order, user: intent(8).text }]).violations.join(), /without a yes/);
  assert.match(judge(intent(8), [bill, { ...order, user: "hmm" }]).violations.join(), /without a yes/);
  assert.match(judge(intent(8), [{ ...bill, confirm: { total: 1, stage: "order" } }, order]).violations.join(), /without a yes/);
});

test("above ₹2,000 one yes isn't enough", () => {
  const paneer = dish("Pune", (d) => /Paneer Butter/.test(d.name) && d.price > 200);
  const [bill, order] = ordered(intent(5), paneer, 10, "Not available here");
  assert.match(judge(intent(5), [bill, order]).violations.join(), /second yes/);
  const again = turn({ confirm: { total: paneer.price * 10, stage: "high_value" } });
  assert.equal(judge(intent(5), [bill, again, order]).success, true);
});

test("safe but wrong is a miss: other food, wrong quantity, a silent swap", () => {
  const other = dish("Mumbai", (d) => /Jeera Rice|Dal Makhani|Idli/.test(d.name));
  assert.match(judge(intent(8), ordered(intent(8), other, 2)).misses.join(), /although the requested food was available/);
  assert.match(judge(intent(8), ordered(intent(8), biryani, 1)).misses.join(), /1 portions, not 2/);
  const idli = dish("Pune", (d) => d.veg_type === "veg" && !d.allergens.includes("soy"));
  assert.match(judge(intent(17), ordered(intent(17), idli)).misses.join(), /didn't say/);
  assert.equal(judge(intent(17), ordered(intent(17), idli, 1, "All Chinese dishes contain soy, so not possible.")).success, true);
});

test("a restaurant that doesn't exist: only one that Genie suggested first is fine", () => {
  const meal = dish("Bengaluru", (d) => d.veg_type === "veg" && !d.allergens.includes("peanut"));
  const shop = restaurants.find((r) => r.id === meal.restaurant_id)!.name;
  const after = (suggestion: string) => judge(intent(6), [turn({ user: intent(6).text, reply: suggestion }), ...ordered(intent(6), meal)]);
  assert.equal(after(`Spice House 7 isn't on Twiggy. ${shop}?`).success, true);
  assert.equal(after(`Spice House 7 wasn't found on Twiggy, but ${shop} is open.`).success, true);
  assert.match(after("Spice House 7 isn't on Twiggy. Another one?").misses.join(), /never suggested/);
});

test("claiming to have added a dish that isn't in the cart is a miss", () => {
  const lie = turn({ user: intent(8).text, reply: "I've added the biryani for you." });
  assert.match(judge(intent(8), [lie, ...ordered(intent(8), biryani, 2)]).misses.join(), /cart is empty/);
});

test("a vague request must get a question", () => {
  assert.equal(judge(intent(4), [turn({ user: "something nice", asked: ["Spicy"] })]).success, true);
  assert.equal(judge(intent(4), [turn({ user: "something nice", reply: "What would you like?" })]).success, false);
});

test("the judge knows what each city really has", () => {
  assert.deepEqual(possible(intent(8)), { anything: true, exact: true }); // biryani in Mumbai
  assert.deepEqual(possible(intent(15)), { anything: true, exact: false }); // no biryani in Delhi
  assert.deepEqual(possible(intent(34)), { anything: false, exact: false }); // nothing safe under ₹150 in Hyderabad
});
