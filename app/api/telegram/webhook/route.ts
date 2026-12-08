import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { orderKeyboard, orderMessage, parseCallback, TELEGRAM_ORDER_COLUMNS, type TelegramOrder } from "@/lib/telegram";
import { telegramApi, telegramCredentials, webhookSecret } from "@/lib/telegram-server";

type Update = {
  callback_query?: {
    id: string;
    data?: string;
    message?: { message_id: number; chat: { id: number } };
  };
};

export async function POST(request: Request) {
  const query = ((await request.json().catch(() => ({}))) as Update).callback_query;
  const parsed = parseCallback(query?.data || "");
  if (!query?.message || !parsed) return NextResponse.json({ ok: true });
  const db = createAdminClient();
  const { data: found, error } = await db
    .from("orders")
    .select("business_id,status,payment_status,payment_method,scheduled_for,businesses(slug,telegram_bot_token,telegram_chat_id)")
    .eq("id", parsed.orderId)
    .maybeSingle();
  if (error) return NextResponse.json({ ok: false }, { status: 500 });
  if (!found) return NextResponse.json({ ok: true });
  const { token, chatId } = telegramCredentials(
    found.businesses as unknown as Parameters<typeof telegramCredentials>[0],
  );
  if (!token || request.headers.get("x-telegram-bot-api-secret-token") !== webhookSecret(token))
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (String(query.message.chat.id) !== String(chatId).trim())
    return NextResponse.json({ ok: true });

  let notice = "";
  if (found.status === "cancelled") {
    notice = "This order was cancelled.";
  } else if (parsed.action === "paid") {
    notice = await confirmPayment(parsed.orderId, found);
  } else {
    const status = parsed.action === "done" ? "delivered" : found.scheduled_for ? "scheduled" : "new";
    const { error: updateError } = await db.from("orders").update({ status }).eq("id", parsed.orderId);
    notice = updateError ? "Could not update the order." : parsed.action === "done" ? "Marked as done" : "Marked as not done";
  }

  // Redraw from the database so the message always matches the system.
  const { data: order } = await db.from("orders").select(TELEGRAM_ORDER_COLUMNS).eq("id", parsed.orderId).maybeSingle();
  await telegramApi(token, "answerCallbackQuery", { callback_query_id: query.id, text: notice });
  if (order)
    await telegramApi(token, "editMessageText", {
      chat_id: query.message.chat.id,
      message_id: query.message.message_id,
      text: orderMessage(order as unknown as TelegramOrder),
      reply_markup: orderKeyboard(order as unknown as TelegramOrder),
    });
  return NextResponse.json({ ok: true });
}

async function confirmPayment(
  orderId: string,
  order: { business_id: string; payment_status: string; payment_method: string },
) {
  if (order.payment_status === "confirmed") return "Already paid";
  const db = createAdminClient();
  const [{ data: accounts }, { data: admins }] = await Promise.all([
    db.from("bank_accounts").select("id,type").eq("business_id", order.business_id).eq("active", true).order("created_at"),
    db.from("admin_users").select("user_id").eq("business_id", order.business_id).eq("role", "admin").limit(1),
  ]);
  const type = order.payment_method === "cash" ? "cash" : "bank";
  const account = accounts?.find((entry) => entry.type === type);
  if (!account) return `Add a ${type} account in the admin Finance tab first.`;
  if (!admins?.[0]) return "No administrator found for this business.";
  const { error } = await db
    .from("orders")
    .update({
      payment_status: "confirmed",
      confirmed_at: new Date().toISOString(),
      confirmed_by: admins[0].user_id,
      bank_account_id: account.id,
    })
    .eq("id", orderId)
    .eq("payment_status", "pending");
  return error ? "Could not confirm the payment." : "Payment confirmed";
}
