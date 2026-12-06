import assert from "node:assert/strict";
import { test } from "node:test";
import { availableStock, hasVariants, isLowStock, totalVariantStock } from "./stock.ts";

const pizza = { stock: 9, variants: [{ name: "Medium", stock: 3 }, { name: "Large", stock: 0 }] };

test("a product without variants uses its own stock", () => {
  assert.equal(hasVariants({ stock: 4 }), false);
  assert.equal(availableStock({ stock: 4 }, ""), 4);
  assert.equal(availableStock({ stock: 4, variants: [] }, "Large"), 4);
});

test("a product with variants uses the stock of the chosen variant", () => {
  assert.equal(hasVariants(pizza), true);
  assert.equal(availableStock(pizza, "Medium"), 3);
  assert.equal(availableStock(pizza, "Large"), 0);
});

test("an unknown or missing variant has no stock", () => {
  assert.equal(availableStock(pizza, "Small"), 0);
  assert.equal(availableStock(pizza, ""), 0);
});

test("a variant without a stock value counts as zero", () => {
  assert.equal(availableStock({ stock: 5, variants: [{ name: "Only" }] }, "Only"), 0);
});

test("the total is the sum of the variants and ignores bad values", () => {
  assert.equal(totalVariantStock(pizza.variants), 3);
  assert.equal(totalVariantStock([{ name: "A", stock: 2 }, { name: "B", stock: -4 }, { name: "C" }]), 2);
  assert.equal(totalVariantStock([]), 0);
});

test("low stock flags a variant that is running out even when the total is fine", () => {
  assert.equal(isLowStock({ stock: 20, variants: [{ name: "A", stock: 19 }, { name: "B", stock: 1 }] }), true);
  assert.equal(isLowStock({ stock: 20, variants: [{ name: "A", stock: 10 }, { name: "B", stock: 10 }] }), false);
  assert.equal(isLowStock({ stock: 3 }), true);
  assert.equal(isLowStock({ stock: 4 }), false);
});
