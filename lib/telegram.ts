export type TelegramOrder = {
  id: string;
  order_number: number;
  customer_name: string;
  room_number: string;
  scheduled_for: string | null;
  payment_method: string;
  payment_status: string;
  status: string;
  total: number;
  order_items: { title_snapshot: string; quantity: number; extras: unknown }[];
};

export const TELEGRAM_ORDER_COLUMNS =
  "id,order_number,customer_name,room_number,scheduled_for,payment_method,payment_status,status,total,order_items(title_snapshot,quantity,extras)";

export function orderMessage(order: TelegramOrder) {
  const when = order.scheduled_for
    ? new Date(order.scheduled_for).toLocaleString("en-CA", { timeZone: "America/Toronto" })
    : "As soon as possible";
  const items = order.order_items.map((item) => {
    const extras = Array.isArray(item.extras)
      ? item.extras.filter((extra): extra is string => typeof extra === "string")
      : [];
    return `• ${item.quantity}× ${item.title_snapshot}${extras.length ? `\n   + ${extras.join(", ")}` : ""}`;
  });
  const done = order.status === "delivered";
  const paid = order.payment_status === "confirmed";
  return `🔔 New order #${order.order_number}\n👤 ${order.customer_name} · Room ${order.room_number}\n\n🍽️ Order\n${items.join("\n")}\n\n🕒 ${when}\n💳 ${order.payment_method === "cash" ? "Cash" : "Interac e-Transfer"}\n💰 $${Number(order.total).toFixed(2)} CAD\n\n${done ? "✅ Done" : "❌ Not done"}\n${paid ? "✅ Paid" : "❌ Not paid"}`;
}

/** callback_data is "<action>:<order id>"; Telegram limits it to 64 bytes. */
export function orderKeyboard(order: TelegramOrder) {
  const row = [
    order.status === "delivered"
      ? { text: "↩️ Mark not done", callback_data: `undone:${order.id}` }
      : { text: "✅ Mark done", callback_data: `done:${order.id}` },
  ];
  // Confirmed payments are locked by the database, so there is no undo button.
  if (order.payment_status !== "confirmed")
    row.push({ text: "💰 Confirm payment", callback_data: `paid:${order.id}` });
  return { inline_keyboard: [row] };
}

export function parseCallback(data: string) {
  const match = /^(done|undone|paid):([0-9a-f-]{36})$/.exec(data);
  return match ? { action: match[1] as "done" | "undone" | "paid", orderId: match[2] } : null;
}
