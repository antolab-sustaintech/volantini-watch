import postgres from "postgres";
import {
  createTelegramClient,
  it,
  telegramUpdateSchema,
  verifyTelegramWebhookSecret,
} from "@volantini-watch/shared";
import { processTelegramUpdate } from "../../../../lib/webhook";

function messageChunks(text: string, maxLength = 3500): string[] {
  const chunks: string[] = [];
  let current = "";
  for (const line of text.split("\n")) {
    if (line.length > maxLength) throw new Error("Telegram response line is too long");
    if (current.length + line.length + 1 > maxLength && current) {
      chunks.push(current);
      current = "";
    }
    current += `${current ? "\n" : ""}${line}`;
  }
  if (current) chunks.push(current);
  return chunks;
}

export async function POST(request: Request): Promise<Response> {
  const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET ?? "";
  if (!verifyTelegramWebhookSecret(request.headers.get("X-Telegram-Bot-Api-Secret-Token"), webhookSecret)) {
    return new Response(null, { status: 401 });
  }
  const databaseUrl = process.env.DATABASE_URL;
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const ownerTelegramId = process.env.OWNER_TELEGRAM_ID?.trim();
  if (!databaseUrl || !token || !ownerTelegramId) {
    return new Response(null, { status: 503 });
  }
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return new Response(null, { status: 400 });
  }
  const parsed = telegramUpdateSchema.safeParse(payload);
  if (!parsed.success) return new Response(null, { status: 400 });

  const sql = postgres(databaseUrl, { max: 1, prepare: false });
  try {
    const result = await processTelegramUpdate(sql, parsed.data, ownerTelegramId);
    const client = createTelegramClient({ token });
    if (result.duplicate && parsed.data.callback_query) {
      await client.answerCallbackQuery(parsed.data.callback_query.id, result.callbackAnswer ?? it.ignored);
      return new Response(null, { status: 200 });
    }
    if (parsed.data.message && result.message) {
      const chunks = messageChunks(result.message.text);
      for (const [index, text] of chunks.entries()) {
        await client.sendMessage({
          chatId: parsed.data.message.chat.id,
          text,
          ...(index === chunks.length - 1 && result.message.inlineKeyboard
            ? { inlineKeyboard: result.message.inlineKeyboard }
            : {}),
        });
      }
    }
    if (parsed.data.callback_query && result.callbackAnswer) {
      await client.answerCallbackQuery(parsed.data.callback_query.id, result.callbackAnswer);
    }
    return new Response(null, { status: 200 });
  } finally {
    await sql.end();
  }
}
