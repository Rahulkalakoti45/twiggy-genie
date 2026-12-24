import assert from "node:assert/strict";
import { test } from "node:test";
import { assertMayTry, countWrong, forgetWrong, loginKey } from "../src/lib/login-limit";

const from = (ip: string) => new Request("http://x", { headers: { "x-forwarded-for": ip } });

test("ten wrong passwords block the next try, only for that email and address, until the wait is over", () => {
  const key = loginKey(from("1.1.1.1"), "a@x.in");
  for (let i = 0; i < 10; i++) { assertMayTry(key, 0); countWrong(key, 0); }
  assert.throws(() => assertMayTry(key, 1000), /Try again in 15 min/);
  assertMayTry(loginKey(from("2.2.2.2"), "a@x.in"), 1000);
  assertMayTry(loginKey(from("1.1.1.1"), "b@x.in"), 1000);
  assertMayTry(key, 15 * 60 * 1000);
});

test("a correct password starts the count again", () => {
  const key = loginKey(from("3.3.3.3"), "a@x.in");
  for (let i = 0; i < 9; i++) countWrong(key, 0);
  forgetWrong(key);
  countWrong(key, 0);
  assertMayTry(key, 0);
});
