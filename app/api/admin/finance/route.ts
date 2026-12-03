import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient, ownerScope, requireAdmin, requireFullAdmin } from "@/lib/supabase/admin";
import { pendingForOwner, summarize, type FinanceLine } from "@/lib/finance";
import { isOwner } from "@/lib/owners";

type OrderItemRow = {
  owner_snapshot: string;
  line_total: number;
  quantity: number;
  purchase_cost_snapshot: number;
  orders: {
    id: string;
    order_number: number;
    customer_name: string;
    created_at: string;
    confirmed_at: string | null;
    payment_status: "pending" | "confirmed";
  };
};

export async function GET(request: Request) {
  const admin = await requireAdmin(request);
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const scope = ownerScope(admin);
  const url = new URL(request.url);
  const days = Math.min(365, Math.max(1, Number(url.searchParams.get("days")) || 30));
  const since = new Date(Date.now() - (days - 1) * 86400000);
  since.setHours(0, 0, 0, 0);
  const supabase = createAdminClient();

  // Lines of confirmed orders in the period, plus every line still awaiting payment.
  async function readLines(status: "confirmed" | "pending") {
    const result: FinanceLine[] = [];
    const pageSize = 1000;
    for (let offset = 0; ; offset += pageSize) {
      let query = supabase
        .from("order_items")
        .select(
          "owner_snapshot,line_total,quantity,purchase_cost_snapshot,orders!inner(id,order_number,customer_name,created_at,confirmed_at,payment_status,status,business_id)",
        )
        .eq("orders.business_id", admin!.businessId)
        .eq("orders.payment_status", status)
        .neq("orders.status", "cancelled");
      if (status === "confirmed") query = query.gte("orders.confirmed_at", since.toISOString());
      if (scope) query = query.eq("owner_snapshot", scope);
      const { data, error } = await query.order("id").range(offset, offset + pageSize - 1);
      if (error) throw error;
      for (const row of (data || []) as unknown as OrderItemRow[]) {
        if (!isOwner(row.owner_snapshot)) continue;
        result.push({
          order_id: row.orders.id,
          order_number: row.orders.order_number,
          customer_name: row.orders.customer_name,
          created_at: row.orders.created_at,
          confirmed_at: row.orders.confirmed_at,
          payment_status: row.orders.payment_status,
          owner: row.owner_snapshot,
          line_total: Number(row.line_total),
          cost: Number(row.purchase_cost_snapshot) * Number(row.quantity),
        });
      }
      if (!data || data.length < pageSize) return result;
    }
  }

  try {
    const [confirmed, pending] = await Promise.all([readLines("confirmed"), readLines("pending")]);
    const lines = [...confirmed, ...pending];
    if (scope) {
      return NextResponse.json({
        role: "partner",
        views: { [scope]: summarize(lines, scope) },
        pending: pendingForOwner(lines, scope),
        accounts: [],
      });
    }
    const { data: accounts, error } = await supabase
      .from("bank_accounts")
      .select("id,name,type,active")
      .eq("business_id", admin.businessId)
      .eq("active", true)
      .order("created_at");
    if (error) throw error;
    return NextResponse.json({
      role: "admin",
      views: {
        all: summarize(lines),
        vitor_lucca: summarize(lines, "vitor_lucca"),
        asher: summarize(lines, "asher"),
      },
      pending: pendingForOwner(lines),
      accounts: accounts || [],
    });
  } catch (error) {
    console.error("finance_read_failed", error);
    return NextResponse.json({ error: "Finance data could not be loaded" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const admin = await requireFullAdmin(request);
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = z.object({ name: z.string().trim().min(2).max(80), type: z.enum(["bank", "cash"]) }).safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: "Invalid account" }, { status: 400 });
  const { data, error } = await createAdminClient().from("bank_accounts").insert({ ...parsed.data, business_id: admin.businessId }).select("id,name,type,active").single();
  return error ? NextResponse.json({ error: error.message }, { status: 500 }) : NextResponse.json(data, { status: 201 });
}

export async function PATCH(request: Request) {
  const admin = await requireFullAdmin(request);
  if (!admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = z.object({ order_id: z.string().uuid(), bank_account_id: z.string().uuid() }).safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: "Select a payment account" }, { status: 400 });
  const supabase = createAdminClient();
  const { data: account } = await supabase.from("bank_accounts").select("id").eq("id", parsed.data.bank_account_id).eq("business_id", admin.businessId).eq("active", true).maybeSingle();
  if (!account) return NextResponse.json({ error: "Invalid payment account" }, { status: 400 });
  const { data, error } = await supabase.from("orders").update({ payment_status: "confirmed", confirmed_at: new Date().toISOString(), confirmed_by: admin.user.id, bank_account_id: account.id }).eq("id", parsed.data.order_id).eq("business_id", admin.businessId).eq("payment_status", "pending").neq("status", "cancelled").select("id").maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ error: "This order is no longer awaiting payment." }, { status: 409 });
  return NextResponse.json(data);
}
