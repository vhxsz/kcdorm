import { NextResponse } from "next/server";
import { createAdminClient, requireFullAdmin, requireUser } from "@/lib/supabase/admin";
import { z } from "zod";
import { orderKeyboard, orderMessage, TELEGRAM_ORDER_COLUMNS, type TelegramOrder } from "@/lib/telegram";
import { telegramApi, telegramCredentials, webhookSecret } from "@/lib/telegram-server";

const orderSchema = z.object({
  business_slug: z.string().trim().min(2).max(80).optional(),
  customer_name: z.string().trim().min(2).max(80),
  room_number: z.string().trim().min(1).max(20),
  scheduled_for: z.string().datetime().nullable().optional(),
  payment_method: z.enum(["etransfer", "cash"]),
  items: z
    .array(
      z.object({
        product_id: z.string().uuid(),
        quantity: z.number().int().min(1).max(20),
        extras: z.array(z.string().max(80)).default([]),
        variant: z.string().max(80).optional().nullable(),
      }),
    )
    .min(1)
    .max(30),
});

export async function POST(request: Request) {
  const parsed = orderSchema.safeParse(await request.json());
  if (!parsed.success)
    return NextResponse.json(
      { error: "Please review your order details" },
      { status: 400 },
    );
  try {
    const supabase = createAdminClient();
    // Manual sales (no store slug) are recorded by the main administrators only.
    const admin = parsed.data.business_slug ? null : await requireFullAdmin(request);
    if (!parsed.data.business_slug && !admin)
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const customer = parsed.data.business_slug ? await requireUser(request) : null;
    if (parsed.data.business_slug && !customer)
      return NextResponse.json({ error: "Sign in to place your order" }, { status: 401 });
    let businessQuery = supabase
      .from("businesses")
      .select("id,name,slug,telegram_bot_token,telegram_chat_id")
      .eq("active", true);
    businessQuery = parsed.data.business_slug
      ? businessQuery.eq("slug", parsed.data.business_slug)
      : businessQuery.eq("id", admin!.businessId);
    const { data: business, error: businessError } =
      await businessQuery.maybeSingle();
    if (businessError) throw businessError;
    if (!business)
      return NextResponse.json({ error: "Business not found" }, { status: 404 });
    if (customer) {
      const { error: profileError } = await supabase.from("customer_profiles").upsert({
        business_id: business.id,
        user_id: customer.id,
        full_name: parsed.data.customer_name,
        room_number: parsed.data.room_number,
        updated_at: new Date().toISOString(),
      }, { onConflict: "business_id,user_id" });
      if (profileError) throw profileError;
    }
    const { data: order, error } = customer
      ? await supabase.rpc("place_customer_order", {
          payload: { ...parsed.data, business_id: business.id },
          customer_id: customer.id,
        })
      : await supabase.rpc("place_order", {
          payload: { ...parsed.data, business_id: business.id },
        });
    if (error) throw error;
    // The order is already saved: a Telegram problem must not fail the request,
    // otherwise the customer retries and orders twice.
    try {
      const { token, chatId } = telegramCredentials(business);
      if (token && chatId) {
        // Only production may claim the bot's webhook, never a preview deploy.
        if (process.env.VERCEL_ENV === "production")
          await telegramApi(token, "setWebhook", {
            url: `${new URL(request.url).origin}/api/telegram/webhook`,
            secret_token: webhookSecret(token),
            allowed_updates: ["callback_query"],
          });
        const { data: saved, error: savedError } = await supabase
          .from("orders")
          .select(TELEGRAM_ORDER_COLUMNS)
          .eq("id", order.id)
          .single();
        if (savedError) throw savedError;
        await telegramApi(token, "sendMessage", {
          chat_id: chatId,
          text: orderMessage(saved as unknown as TelegramOrder),
          reply_markup: orderKeyboard(saved as unknown as TelegramOrder),
        });
      }
    } catch (telegramError) {
      console.error("telegram_notify_failed", telegramError);
    }
    return NextResponse.json(order, { status: 201 });
  } catch (error) {
    console.error("order_create_failed", error);
    const message = error instanceof Error
      ? error.message
      : typeof error === "object" && error && "message" in error
        ? String(error.message)
        : "";
    if (message.includes("Item unavailable")) {
      return NextResponse.json(
        { error: "One or more items are sold out or no longer have enough stock. Please update your cart." },
        { status: 409 },
      );
    }
    if (message.includes("Invalid variant")) {
      return NextResponse.json(
        { error: "A selected size or variant is no longer available. Please update your cart." },
        { status: 409 },
      );
    }
    return NextResponse.json(
      { error: "We could not place your order. Please try again." },
      { status: 500 },
    );
  }
}
