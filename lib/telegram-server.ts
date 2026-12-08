import "server-only";
import { createHash } from "node:crypto";

type Business = { slug: string; telegram_bot_token: string | null; telegram_chat_id: string | null };

/** The principal business falls back to the credentials configured in Vercel. */
export function telegramCredentials(business: Business) {
  const main = business.slug === "main";
  return {
    token: business.telegram_bot_token || (main ? process.env.TELEGRAM_BOT_TOKEN : null),
    chatId: business.telegram_chat_id || (main ? process.env.TELEGRAM_CHAT_ID : null),
  };
}

/** Telegram echoes this in a header, proving a webhook call really came from it. */
export function webhookSecret(token: string) {
  return createHash("sha256").update(`webhook:${token}`).digest("hex");
}

export async function telegramApi(token: string, method: string, body: object) {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) console.error("telegram_failed", method, response.status, await response.text());
}
