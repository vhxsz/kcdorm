import { NextResponse } from "next/server";
import { createAdminClient, ownerScope, requireAdmin, requireFullAdmin } from "@/lib/supabase/admin";

const ORDER_COLUMNS =
  "id,order_number,customer_name,room_number,payment_method,payment_status,status,total,scheduled_for,created_at";
const ITEM_COLUMNS = "title_snapshot,quantity,unit_price,extras,owner_snapshot,line_total";

export async function GET(request: Request) {
  const admin = await requireAdmin(request);
  if (!admin)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const scope = ownerScope(admin);
  let query = createAdminClient()
    .from("orders")
    .select(`${ORDER_COLUMNS},order_items${scope ? "!inner" : ""}(${ITEM_COLUMNS})`)
    .eq("business_id", admin.businessId);
  // Partners only get orders containing their items, and only their own lines.
  if (scope) query = query.eq("order_items.owner_snapshot", scope);
  const { data, error } = await query
    .order("created_at", { ascending: false })
    .limit(100);
  if (error)
    return NextResponse.json({ error: error.message }, { status: 500 });
  if (!scope) return NextResponse.json(data);
  return NextResponse.json(
    data.map((order) => ({
      ...order,
      total: Math.round(
        order.order_items.reduce((sum, item) => sum + Number(item.line_total), 0) * 100,
      ) / 100,
    })),
  );
}

export async function DELETE(request: Request) {
  const admin = await requireFullAdmin(request);
  if (!admin)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = new URL(request.url).searchParams.get("id");
  if (!id)
    return NextResponse.json({ error: "Missing sale ID" }, { status: 400 });
  const supabase = createAdminClient();
  const { data: sale, error: lookupError } = await supabase
    .from("orders")
    .select("payment_status")
    .eq("id", id)
    .eq("business_id", admin.businessId)
    .maybeSingle();
  if (lookupError)
    return NextResponse.json({ error: lookupError.message }, { status: 500 });
  if (!sale)
    return NextResponse.json({ error: "Sale not found" }, { status: 404 });
  if (sale.payment_status === "confirmed")
    return NextResponse.json(
      { error: "Confirmed payments cannot be deleted." },
      { status: 409 },
    );
  const { error } = await supabase
    .from("orders")
    .delete()
    .eq("id", id)
    .eq("business_id", admin.businessId)
    .eq("payment_status", "pending");
  return error
    ? NextResponse.json({ error: error.message }, { status: 500 })
    : NextResponse.json({ deleted: true });
}
