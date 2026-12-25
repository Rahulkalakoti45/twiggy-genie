import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import dishes from "../data/dishes.json";
import { hasPhoto } from "../src/components/dish-photo";

test("every dish on the menu has its own photo, in both sizes", () => {
  for (const name of new Set(dishes.map((d) => d.name.replace(/ \(.*\)$/, "")))) {
    assert.ok(hasPhoto(name), name);
    const file = join(__dirname, "..", "public", "dishes", name.toLowerCase().replaceAll(" ", "-"));
    assert.ok(existsSync(`${file}.webp`) && existsSync(`${file}-small.webp`), file);
  }
  assert.ok(hasPhoto("Masala Dosa (Large)") && !hasPhoto("South Indian"));
});
