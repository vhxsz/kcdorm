import type { Owner } from "./owners";

// One sold line of an order, with the order fields finance needs.
export type FinanceLine = {
  order_id: string;
  order_number: number;
  customer_name: string;
  created_at: string;
  confirmed_at: string | null;
  payment_status: "pending" | "confirmed";
  owner: Owner;
  line_total: number;
  /** purchase_cost_snapshot × quantity */
  cost: number;
};

export type FinanceSummary = {
  revenue: number;
  costs: number;
  profit: number;
  margin: number;
  confirmed_sales: number;
  daily: { date: string; revenue: number; profit: number }[];
};

export type PendingOrder = {
  id: string;
  order_number: number;
  customer_name: string;
  created_at: string;
  total: number;
};

const cents = (value: number) => Math.round(value * 100) / 100;

function ownedBy(lines: FinanceLine[], owner?: Owner) {
  return owner ? lines.filter((line) => line.owner === owner) : lines;
}

/** Totals of confirmed lines, optionally for one owner only. */
export function summarize(lines: FinanceLine[], owner?: Owner): FinanceSummary {
  const confirmed = ownedBy(lines, owner).filter((line) => line.payment_status === "confirmed");
  let revenue = 0;
  let costs = 0;
  const orders = new Set<string>();
  const daily = new Map<string, { date: string; revenue: number; profit: number }>();
  for (const line of confirmed) {
    revenue += Number(line.line_total);
    costs += Number(line.cost);
    orders.add(line.order_id);
    const date = String(line.confirmed_at || line.created_at).slice(0, 10);
    const day = daily.get(date) || { date, revenue: 0, profit: 0 };
    day.revenue += Number(line.line_total);
    day.profit += Number(line.line_total) - Number(line.cost);
    daily.set(date, day);
  }
  const profit = revenue - costs;
  return {
    revenue: cents(revenue),
    costs: cents(costs),
    profit: cents(profit),
    margin: revenue ? cents((profit / revenue) * 100) : 0,
    confirmed_sales: orders.size,
    daily: Array.from(daily.values())
      .map((day) => ({ date: day.date, revenue: cents(day.revenue), profit: cents(day.profit) }))
      .sort((a, b) => a.date.localeCompare(b.date)),
  };
}

/** Orders awaiting payment, with the total of the owner's lines only. */
export function pendingForOwner(lines: FinanceLine[], owner?: Owner): PendingOrder[] {
  const orders = new Map<string, PendingOrder>();
  for (const line of ownedBy(lines, owner)) {
    if (line.payment_status !== "pending") continue;
    const order = orders.get(line.order_id) || {
      id: line.order_id,
      order_number: line.order_number,
      customer_name: line.customer_name,
      created_at: line.created_at,
      total: 0,
    };
    order.total = cents(order.total + Number(line.line_total));
    orders.set(line.order_id, order);
  }
  return Array.from(orders.values()).sort((a, b) => b.created_at.localeCompare(a.created_at));
}
