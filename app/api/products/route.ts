import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient, ownerScope, requireAdmin, type AdminContext } from "@/lib/supabase/admin";
import { OWNERS } from "@/lib/owners";
import { popularityRanks } from "@/lib/popularity";

const PUBLIC_COLUMNS =
  "id,title,description,price,stock,weight_grams,measure_value,measure_unit,delivery_minutes,image_url,category,category_id,featured,extras,variants,created_at";
const ADMIN_COLUMNS = `${PUBLIC_COLUMNS},cost_price,owner`;

const productSchema = z.object({
  title: z.string().min(2).max(100),
  description: z.string().max(500),
  price: z.number().positive().max(10000),
  cost_price: z.number().min(0).max(10000).default(0),
  stock: z.number().int().min(0).max(10000),
  weight_grams: z.number().int().positive().max(100000).optional().nullable(),
  measure_value: z.number().int().positive().max(100000).optional().nullable(),
  measure_unit: z.enum(["g", "ml"]).default("g"),
  delivery_minutes: z.number().int().min(1).max(240),
  image_url: z.string().url().optional().nullable(),
  category: z.string().min(2).max(50).default("Pizzas"),
  category_id: z.string().uuid().optional().nullable(),
  featured: z.boolean().default(false),
  owner: z.enum(OWNERS).optional(),
  extras: z
    .array(z.object({ name: z.string(), price: z.number().min(0), image_url: z.string().max(600).optional().nullable() }))
    .default([]),
  variants: z.array(z.object({
    name: z.string().min(1).max(80),
    price: z.number().min(0),
    stock: z.number().int().min(0).max(10000).default(0),
    measure_value: z.number().int().positive().optional().nullable(),
    measure_unit: z.enum(["g", "ml"]).optional().nullable(),
    image_url: z.string().max(600).optional().nullable(),
  })).default([]),
});

type ProductInput = z.infer<typeof productSchema>;

/** Resolves the category name and forces a partner's products to their own owner. */
async function prepareProduct(admin: AdminContext, product: ProductInput) {
  const scope = ownerScope(admin);
  // An omitted owner keeps the stored one on edit and the database default on create.
  const prepared = { ...product, owner: scope ?? product.owner };
  if (prepared.category_id) {
    const { data: category } = await createAdminClient()
      .from("product_categories")
      .select("id,name")
      .eq("id", prepared.category_id)
      .eq("business_id", admin.businessId)
      .maybeSingle();
    if (!category) return null;
    prepared.category = category.name;
  }
  return prepared;
}

export async function GET(request: Request) {
  try {
    const slug = new URL(request.url).searchParams.get("business");
    const admin = slug ? null : await requireAdmin(request);
    if (!slug && !admin)
      return NextResponse.json({ error: "Business is required" }, { status: 400 });
    const supabase = createAdminClient();
    const { data: business, error: businessError } = await supabase
      .from("businesses")
      .select("id,name,slug")
      .eq(slug ? "slug" : "id", slug || admin!.businessId)
      .eq("active", true)
      .maybeSingle();
    if (businessError) throw businessError;
    if (!business)
      return NextResponse.json({ error: "Business not found" }, { status: 404 });

    let productsQuery = supabase
      .from("products")
      .select(admin ? ADMIN_COLUMNS : PUBLIC_COLUMNS)
      .eq("business_id", business.id)
      .eq("active", true);
    const scope = admin ? ownerScope(admin) : null;
    if (scope) productsQuery = productsQuery.eq("owner", scope);
    const { data, error } = await productsQuery.order("created_at");
    if (error) throw error;

    const [{ data: categories }, { data: soldItems }] = await Promise.all([
      supabase
        .from("product_categories")
        .select("id,name,slug,sort_order")
        .eq("business_id", business.id)
        .eq("active", true)
        .order("sort_order")
        .order("name"),
      supabase
        .from("order_items")
        .select("product_id,quantity,orders!inner(business_id,status,payment_status)")
        .eq("orders.business_id", business.id)
        .eq("orders.payment_status", "confirmed")
        .neq("orders.status", "cancelled"),
    ]);
    const sales = new Map<string, number>();
    for (const line of soldItems || [])
      sales.set(line.product_id, (sales.get(line.product_id) || 0) + Number(line.quantity || 0));
    // Raw unit counts stay private; the storefront only needs the ranking.
    const ranks = popularityRanks(sales);
    const products = ((data || []) as unknown as Array<{ id: string }>).map((product) => ({
      ...product,
      popularity_rank: ranks.get(product.id) ?? null,
    }));
    return NextResponse.json({ business, products, categories: categories || [] }, {
      headers: admin
        ? { "Cache-Control": "no-store" }
        : { "Cache-Control": "s-maxage=30, stale-while-revalidate=120" },
    });
  } catch (error) {
    console.error("products_read_failed", error);
    return NextResponse.json(
      { error: "The menu is temporarily unavailable" },
      { status: 503 },
    );
  }
}

export async function POST(request: Request) {
  const admin = await requireAdmin(request);
  if (!admin)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = productSchema.safeParse(await request.json());
  if (!parsed.success)
    return NextResponse.json(
      { error: "Invalid product details", issues: parsed.error.flatten() },
      { status: 400 },
    );
  const product = await prepareProduct(admin, parsed.data);
  if (!product)
    return NextResponse.json({ error: "Invalid category" }, { status: 400 });
  const { data, error } = await createAdminClient()
    .from("products")
    .insert({ ...product, business_id: admin.businessId })
    .select(ADMIN_COLUMNS)
    .single();
  return error
    ? NextResponse.json({ error: error.message }, { status: 500 })
    : NextResponse.json(data, { status: 201 });
}

export async function PATCH(request: Request) {
  const admin = await requireAdmin(request);
  if (!admin)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = productSchema
    .extend({ id: z.string().uuid() })
    .safeParse(await request.json());
  if (!parsed.success)
    return NextResponse.json(
      { error: "Invalid product details", issues: parsed.error.flatten() },
      { status: 400 },
    );
  const { id, ...input } = parsed.data;
  const product = await prepareProduct(admin, input);
  if (!product)
    return NextResponse.json({ error: "Invalid category" }, { status: 400 });
  let query = createAdminClient()
    .from("products")
    .update({ ...product, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("business_id", admin.businessId);
  const scope = ownerScope(admin);
  if (scope) query = query.eq("owner", scope);
  const { data, error } = await query.select(ADMIN_COLUMNS).maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ error: "Product not found" }, { status: 404 });
  return NextResponse.json(data);
}

export async function DELETE(request: Request) {
  const admin = await requireAdmin(request);
  if (!admin)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = new URL(request.url).searchParams.get("id");
  if (!id || !z.string().uuid().safeParse(id).success)
    return NextResponse.json({ error: "Invalid product ID" }, { status: 400 });

  // Soft deletion preserves references used by previous sales.
  let query = createAdminClient()
    .from("products")
    .update({ active: false, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("business_id", admin.businessId);
  const scope = ownerScope(admin);
  if (scope) query = query.eq("owner", scope);
  const { data, error } = await query.select("id").maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ error: "Product not found" }, { status: 404 });
  return new NextResponse(null, { status: 204 });
}
