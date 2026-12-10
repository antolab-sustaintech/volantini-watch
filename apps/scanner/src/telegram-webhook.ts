import { z } from "zod";

const responseSchema = z.object({ ok: z.literal(true), result: z.literal(true) });

export async function configureTelegramWebhook(
  env: NodeJS.ProcessEnv,
  fetchImpl: typeof globalThis.fetch = globalThis.fetch,
): Promise<void> {
  const token = env.TELEGRAM_BOT_TOKEN?.trim();
  const secret = env.TELEGRAM_WEBHOOK_SECRET?.trim();
  const publicAppUrl = env.PUBLIC_APP_URL?.trim();
  if (!token || !secret || !publicAppUrl) {
    throw new Error("TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET, and PUBLIC_APP_URL are required");
  }
  const base = new URL(publicAppUrl);
  if (base.protocol !== "https:" || base.username || base.password || base.search || base.hash) {
    throw new Error("PUBLIC_APP_URL must be a public HTTPS URL without credentials/query");
  }
  const webhookUrl = new URL("/api/telegram/webhook", base).toString();
  let response: Response;
  try {
    response = await fetchImpl(`https://api.telegram.org/bot${token}/setWebhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: webhookUrl,
        secret_token: secret,
        allowed_updates: ["message", "callback_query"],
      }),
    });
  } catch {
    throw new Error("Telegram setWebhook request failed");
  }
  if (!response.ok) throw new Error(`Telegram setWebhook failed with HTTP ${response.status}`);
  const parsed = responseSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new Error("Telegram setWebhook returned an invalid response");
}
