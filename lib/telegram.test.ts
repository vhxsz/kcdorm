import assert from "node:assert/strict";
import { test } from "node:test";
import { orderKeyboard, orderMessage, parseCallback, type TelegramOrder } from "./telegram.ts";

const id = "00000000-0000-4000-8000-000000000001";
const order: TelegramOrder = {
  id, order_number: 7, customer_name: "Sam", room_number: "12", scheduled_for: null,
  payment_method: "cash", payment_status: "pending", status: "new", total: 10,
  order_items: [{ title_snapshot: "Pizza", quantity: 1, extras: [] }],
};

test("new order shows both crosses and both buttons", () => {
  assert.match(orderMessage(order), /❌ Not done\n❌ Not paid/);
  assert.equal(orderKeyboard(order).inline_keyboard[0].length, 2);
});

test("done and paid order shows checks and only the undo button", () => {
  const finished = { ...order, status: "delivered", payment_status: "confirmed" };
  assert.match(orderMessage(finished), /✅ Done\n✅ Paid/);
  assert.deepEqual(orderKeyboard(finished).inline_keyboard[0].map((b) => b.callback_data), [`undone:${id}`]);
});

test("callback data is parsed strictly and fits Telegram's limit", () => {
  assert.deepEqual(parseCallback(`paid:${id}`), { action: "paid", orderId: id });
  assert.equal(parseCallback("paid:abc"), null);
  assert.ok(`undone:${id}`.length <= 64);
});
