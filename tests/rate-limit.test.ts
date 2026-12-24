import assert from "node:assert/strict";
import { test } from "node:test";
import { addressOf, limiter } from "../src/lib/rate-limit";

const three = () => limiter(3, 15 * 60_000, (wait) => `Wait ${wait}`);

test("the limit blocks one key only, says how long to wait, and ends with its window", () => {
  const limit = three();
  for (let i = 0; i < 3; i++) limit.hit("a", 0);
  assert.throws(() => limit.hit("a", 1000), { code: "TOO_MANY_REQUESTS", status: 429, message: "Wait 15 min" });
  assert.throws(() => limit.hit("a", 15 * 60_000 - 5000), /Wait 5 s/);
  limit.hit("b", 1000);
  limit.hit("a", 15 * 60_000);
});

test("forgetting a key starts its count again", () => {
  const limit = three();
  for (let i = 0; i < 3; i++) limit.count("a", 0);
  limit.forget("a");
  limit.check("a", 0);
});

test("the address is the first one in x-forwarded-for", () => {
  assert.equal(addressOf(new Request("http://x", { headers: { "x-forwarded-for": "1.1.1.1, 2.2.2.2" } })), "1.1.1.1");
});
