"use client";

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createClient as createSupabaseClient } from "@/lib/supabase/browser";
import type { FinanceSummary, PendingOrder } from "@/lib/finance";
import { OWNER_LABELS, type AdminRole, type Owner } from "@/lib/owners";

type FinanceView = "all" | Owner;

type FinanceData = {
  role: AdminRole;
  views: Partial<Record<FinanceView, FinanceSummary>>;
  pending: PendingOrder[];
  accounts: Array<{ id: string; name: string; type: "bank" | "cash" }>;
};

const VIEW_LABELS: Record<FinanceView, string> = { all: "Overall", ...OWNER_LABELS };
const money = (value: number) => `$${Number(value).toFixed(2)}`;

async function authorizedFetch(url: string, init?: RequestInit) {
  const { data } = await createSupabaseClient().auth.getSession();
  if (!data.session) throw new Error("Your session has expired.");
  return fetch(url, {
    ...init,
    cache: "no-store",
    headers: { ...(init?.headers || {}), authorization: `Bearer ${data.session.access_token}` },
  });
}

export function MarginPreview({ cost, price }: { cost: number; price: number }) {
  const profit = price - cost;
  const margin = price > 0 ? (profit / price) * 100 : 0;
  return (
    <div className="col-span-2 rounded-2xl bg-[#edf1ff] px-4 py-3 text-sm font-semibold text-[#172039]">
      Estimated profit: <b>${profit.toFixed(2)}</b> per unit · Margin: <b>{margin.toFixed(1)}%</b>
      <p className="mt-1 text-xs font-normal text-[#6d7893]">Based on the purchase cost and selling price, before other operating expenses.</p>
    </div>
  );
}

export function FinanceDashboard({ role }: { role: AdminRole }) {
  const [days, setDays] = useState("30");
  const [view, setView] = useState<FinanceView>("all");
  const [data, setData] = useState<FinanceData | null>(null);
  const [message, setMessage] = useState("");
  const [reload, setReload] = useState(0);
  const isMainAdmin = role === "admin";

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const response = await authorizedFetch(`/api/admin/finance?days=${days}`);
        const payload = (await response.json()) as FinanceData & { error?: string };
        if (!active) return;
        if (response.ok) setData(payload);
        else setMessage(payload.error || "Finance data could not be loaded.");
      } catch (error) {
        if (active) setMessage(error instanceof Error ? error.message : "Finance data could not be loaded.");
      }
    })();
    return () => { active = false; };
  }, [days, reload]);

  async function addAccount(form: FormData) {
    setMessage("Saving account...");
    const response = await authorizedFetch("/api/admin/finance", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: form.get("name"), type: form.get("type") }),
    });
    setMessage(response.ok ? "Account added." : "The account could not be added.");
    if (response.ok) setReload((value) => value + 1);
  }

  async function confirmPayment(orderId: string, accountId: string) {
    if (!accountId) { setMessage("Select the account that received the payment."); return; }
    const response = await authorizedFetch("/api/admin/finance", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ order_id: orderId, bank_account_id: accountId }),
    });
    setMessage(response.ok ? "Payment confirmed and included in finance totals." : "Payment could not be confirmed.");
    if (response.ok) setReload((value) => value + 1);
  }

  if (!data) return <div className="rounded-[26px] border bg-white p-8">{message || "Loading finance dashboard..."}</div>;

  const availableViews = Object.keys(data.views) as FinanceView[];
  const activeView: FinanceView = isMainAdmin && availableViews.includes(view) ? view : availableViews[0];
  const summary = data.views[activeView];
  if (!summary) return <div className="rounded-[26px] border bg-white p-8">Finance data could not be loaded.</div>;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-3xl font-black">{isMainAdmin ? "Finance dashboard" : `${VIEW_LABELS[activeView]} finance`}</h3>
          <p className="text-sm text-[#6d7893]">
            Only administrator-confirmed payments are included. Mixed orders are split by the owner of each item.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {isMainAdmin && (
            <div role="tablist" aria-label="Accounts" className="flex rounded-xl border bg-white p-1">
              {availableViews.map((entry) => (
                <button
                  key={entry}
                  type="button"
                  role="tab"
                  aria-selected={activeView === entry}
                  onClick={() => setView(entry)}
                  className={`rounded-lg px-3 py-1.5 text-sm font-bold ${activeView === entry ? "bg-[#172039] text-white" : "text-[#6d7893]"}`}
                >
                  {VIEW_LABELS[entry]}
                </button>
              ))}
            </div>
          )}
          <select value={days} onChange={(event) => setDays(event.target.value)} className="h-11 rounded-xl border bg-white px-4">
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
            <option value="365">Last 12 months</option>
          </select>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[["Revenue", money(summary.revenue)], ["Total costs", money(summary.costs)], ["Profit", money(summary.profit)], ["Margin", `${summary.margin.toFixed(1)}%`]].map(([label, value]) => (
          <div key={label} className="rounded-3xl border bg-white p-5">
            <p className="text-sm font-bold text-[#6d7893]">{label}</p>
            <p className="mt-2 text-3xl font-black">{value}</p>
          </div>
        ))}
      </div>
      {isMainAdmin && activeView === "all" && (
        <div className="grid gap-4 sm:grid-cols-2">
          {(["vitor_lucca", "asher"] as const).map((owner) => {
            const part = data.views[owner];
            if (!part) return null;
            return (
              <button key={owner} type="button" onClick={() => setView(owner)} className="rounded-3xl border bg-white p-5 text-left">
                <p className="text-sm font-bold text-[#6d7893]">{OWNER_LABELS[owner]}</p>
                <p className="mt-2 text-xl font-black">{money(part.revenue)} revenue · {money(part.profit)} profit</p>
                <p className="text-xs text-[#6d7893]">{part.confirmed_sales} paid orders with their items</p>
              </button>
            );
          })}
        </div>
      )}
      <div className="rounded-[26px] border bg-white p-6">
        <h4 className="mb-5 text-xl font-black">Revenue and profit</h4>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={summary.daily}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} />
              <Tooltip formatter={(value) => money(Number(value))} />
              <Bar dataKey="revenue" fill="#f6efe2" radius={[6, 6, 0, 0]} />
              <Bar dataKey="profit" fill="#ff8a5c" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
      <div className={`grid gap-5 ${isMainAdmin ? "lg:grid-cols-[1.5fr_.8fr]" : ""}`}>
        <div className="rounded-[26px] border bg-white p-6">
          <h4 className="text-xl font-black">Payments awaiting confirmation</h4>
          {!isMainAdmin && <p className="mt-1 text-sm text-[#6d7893]">Amounts show your items only. Payments are confirmed by the main administrators.</p>}
          <div className="mt-4 space-y-3">
            {data.pending.length === 0
              ? <p className="text-sm text-[#6d7893]">No pending payments.</p>
              : data.pending.map((order) => (
                <PendingPayment key={order.id} order={order} accounts={data.accounts} onConfirm={isMainAdmin ? confirmPayment : undefined} />
              ))}
          </div>
        </div>
        {isMainAdmin && (
          <div className="rounded-[26px] border bg-white p-6">
            <h4 className="text-xl font-black">Payment accounts</h4>
            <div className="my-4 space-y-2">
              {data.accounts.map((account) => <div key={account.id} className="rounded-xl bg-[#f3f6fb] px-4 py-3 text-sm font-bold">{account.name} · {account.type}</div>)}
            </div>
            <form action={addAccount} className="space-y-3">
              <Input required name="name" placeholder="Partner bank account" />
              <select name="type" className="h-11 w-full rounded-xl border bg-white px-3">
                <option value="bank">Bank account</option>
                <option value="cash">Cash</option>
              </select>
              <Button type="submit" className="w-full rounded-xl bg-[#172039]"><Plus className="size-4" /> Add account</Button>
            </form>
          </div>
        )}
      </div>
      {message && <p className="rounded-xl bg-[#edf1ff] p-4 text-sm font-bold text-[#2457ff]">{message}</p>}
    </div>
  );
}

function PendingPayment({
  order,
  accounts,
  onConfirm,
}: {
  order: PendingOrder;
  accounts: FinanceData["accounts"];
  onConfirm?: (orderId: string, accountId: string) => void;
}) {
  const [accountId, setAccountId] = useState("");
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl border p-4">
      <div className="min-w-44 flex-1">
        <b>#{order.order_number} · {order.customer_name}</b>
        <p className="text-sm text-[#6d7893]">${Number(order.total).toFixed(2)} CAD</p>
      </div>
      {onConfirm && (
        <>
          <select value={accountId} onChange={(event) => setAccountId(event.target.value)} className="h-10 rounded-xl border bg-white px-3">
            <option value="">Select destination</option>
            {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
          </select>
          <Button type="button" onClick={() => onConfirm(order.id, accountId)} className="rounded-xl bg-[#2457ff]">Confirm payment</Button>
        </>
      )}
    </div>
  );
}
