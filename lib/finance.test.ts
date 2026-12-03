import { test } from "node:test";
import assert from "node:assert/strict";
import { pendingForOwner, summarize, type FinanceLine } from "./finance.ts";

function line(overrides: Partial<FinanceLine>): FinanceLine {
  return {
    order_id: "order-1",
    order_number: 1,
    customer_name: "Alex",
    created_at: "2026-12-01T10:00:00.000Z",
    confirmed_at: "2026-12-01T11:00:00.000Z",
    payment_status: "confirmed",
    owner: "vitor_lucca",
    line_total: 0,
    cost: 0,
    ...overrides,
  };
}

const mixedOrder = [
  line({ owner: "vitor_lucca", line_total: 29, cost: 8 }),
  line({ owner: "asher", line_total: 5, cost: 2 }),
];

test("summarize splits a mixed order by owner", () => {
  const asher = summarize(mixedOrder, "asher");
  assert.equal(asher.revenue, 5);
  assert.equal(asher.costs, 2);
  assert.equal(asher.profit, 3);
  assert.equal(asher.margin, 60);
  assert.equal(asher.confirmed_sales, 1);
  assert.equal(summarize(mixedOrder, "vitor_lucca").revenue, 29);
  const all = summarize(mixedOrder);
  assert.equal(all.revenue, 34);
  assert.equal(all.confirmed_sales, 1);
});

test("summarize ignores pending lines", () => {
  const pending = mixedOrder.map((entry) => ({ ...entry, payment_status: "pending" as const, confirmed_at: null }));
  const result = summarize(pending);
  assert.equal(result.revenue, 0);
  assert.equal(result.margin, 0);
  assert.equal(result.confirmed_sales, 0);
  assert.deepEqual(result.daily, []);
});

test("summarize groups daily by confirmation date", () => {
  const result = summarize([
    line({ order_id: "b", confirmed_at: "2026-12-02T09:00:00.000Z", line_total: 10, cost: 4 }),
    line({ order_id: "a", confirmed_at: "2026-12-01T09:00:00.000Z", line_total: 20, cost: 5 }),
  ]);
  assert.deepEqual(result.daily, [
    { date: "2026-12-01", revenue: 20, profit: 15 },
    { date: "2026-12-02", revenue: 10, profit: 6 },
  ]);
  assert.equal(result.confirmed_sales, 2);
});

test("summarize rounds money to cents", () => {
  const result = summarize([line({ line_total: 0.1, cost: 0 }), line({ line_total: 0.2, cost: 0 })]);
  assert.equal(result.revenue, 0.3);
});

test("pendingForOwner shows only the owner subtotal", () => {
  const pending = [
    ...mixedOrder.map((entry) => ({ ...entry, payment_status: "pending" as const, confirmed_at: null })),
    line({ order_id: "order-2", order_number: 2, payment_status: "pending", confirmed_at: null, created_at: "2026-12-02T10:00:00.000Z", line_total: 12 }),
  ];
  const asher = pendingForOwner(pending, "asher");
  assert.equal(asher.length, 1);
  assert.equal(asher[0].id, "order-1");
  assert.equal(asher[0].total, 5);
  const all = pendingForOwner(pending);
  assert.deepEqual(all.map((order) => [order.order_number, order.total]), [[2, 12], [1, 34]]);
});

test("pendingForOwner ignores confirmed lines", () => {
  assert.deepEqual(pendingForOwner(mixedOrder), []);
});
