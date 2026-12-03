import { test } from "node:test";
import assert from "node:assert/strict";
import { popularityRanks } from "./popularity.ts";

test("popularityRanks orders sold products without exposing counts", () => {
  const ranks = popularityRanks(new Map([["a", 3], ["b", 10], ["c", 0], ["d", 5]]));
  assert.deepEqual(Object.fromEntries(ranks), { b: 1, d: 2, a: 3 });
});

test("popularityRanks keeps only the top entries", () => {
  const sales = new Map(Array.from({ length: 15 }, (_, index) => [`p${index}`, index + 1] as [string, number]));
  const ranks = popularityRanks(sales, 10);
  assert.equal(ranks.size, 10);
  assert.equal(ranks.get("p14"), 1);
  assert.equal(ranks.has("p0"), false);
});
