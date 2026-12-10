import { Buffer } from "node:buffer";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const telegramIdSchema = z
  .number()
  .int()
  .safe()
  .transform((value) => value.toString());

export type TelegramId = z.output<typeof telegramIdSchema>;

const telegramMessageIdSchema = z
  .number()
  .int()
  .positive()
  .safe()
  .transform((value) => value.toString());

export const telegramUserSchema = z.object({
  id: telegramIdSchema.refine((value) => /^[1-9][0-9]*$/.test(value), {
    message: "Telegram user id must be positive",
  }),
});

export const telegramChatSchema = z.object({
  id: telegramIdSchema,
  type: z.enum(["private", "group", "supergroup", "channel"]),
});

export const telegramMessageSchema = z.object({
  message_id: telegramMessageIdSchema,
  from: telegramUserSchema.optional(),
  chat: telegramChatSchema,
  text: z.string().optional(),
});

const telegramCallbackDataSchema = z
  .string()
  .min(1)
  .refine((value) => Buffer.byteLength(value, "utf8") <= 64, {
    message: "Telegram callback data must be at most 64 UTF-8 bytes",
  });

export const telegramCallbackQuerySchema = z.object({
  id: z.string().min(1),
  from: telegramUserSchema,
  message: telegramMessageSchema.optional(),
  data: telegramCallbackDataSchema.optional(),
});

/** Unknown update kinds are ignored by leaving both supported fields absent. */
export const telegramUpdateSchema = z.object({
  update_id: z
    .number()
    .int()
    .nonnegative()
    .safe()
    .transform((value) => value.toString()),
  message: telegramMessageSchema.optional(),
  callback_query: telegramCallbackQuerySchema.optional(),
});

export type TelegramUser = z.infer<typeof telegramUserSchema>;
export type TelegramChat = z.infer<typeof telegramChatSchema>;
export type TelegramMessage = z.infer<typeof telegramMessageSchema>;
export type TelegramCallbackQuery = z.infer<typeof telegramCallbackQuerySchema>;
export type TelegramUpdate = z.infer<typeof telegramUpdateSchema>;

export interface TelegramInlineKeyboardButton {
  text: string;
  callbackData: string;
}

export type TelegramInlineKeyboard = ReadonlyArray<
  ReadonlyArray<TelegramInlineKeyboardButton>
>;

export interface TelegramSendMessageInput {
  chatId: string;
  text: string;
  inlineKeyboard?: TelegramInlineKeyboard;
}

export interface TelegramClient {
  sendMessage(input: TelegramSendMessageInput): Promise<TelegramId>;
  answerCallbackQuery(callbackQueryId: string, text?: string): Promise<void>;
}

export interface TelegramClientOptions {
  token: string;
  fetchImpl?: typeof globalThis.fetch;
}

const telegramResponseEnvelopeSchema = z.object({
  ok: z.boolean(),
  result: z.unknown().optional(),
  error_code: z.number().int().optional(),
});

const telegramSendMessageResultSchema = z.object({
  message_id: telegramMessageIdSchema,
});

const telegramAnswerCallbackQueryResultSchema = z.literal(true);

type TelegramMethod = "sendMessage" | "answerCallbackQuery";

function invalidResponse(method: TelegramMethod): Error {
  return new Error(`Telegram ${method} returned an invalid response`);
}

export function createTelegramClient(
  options: TelegramClientOptions,
): TelegramClient {
  if (options.token.length === 0) {
    throw new TypeError("Telegram bot token must not be empty");
  }
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;

  async function request(
    method: TelegramMethod,
    payload: Record<string, unknown>,
  ): Promise<unknown> {
    let response: Response;
    try {
      response = await fetchImpl(
        `https://api.telegram.org/bot${options.token}/${method}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
    } catch {
      throw new Error(`Telegram ${method} request failed`);
    }

    if (!response.ok) {
      throw new Error(
        `Telegram ${method} failed with HTTP ${response.status}`,
      );
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw invalidResponse(method);
    }

    const envelope = telegramResponseEnvelopeSchema.safeParse(body);
    if (!envelope.success) throw invalidResponse(method);
    if (!envelope.data.ok) {
      const suffix =
        envelope.data.error_code === undefined
          ? ""
          : ` with error code ${envelope.data.error_code}`;
      throw new Error(`Telegram ${method} failed${suffix}`);
    }
    return envelope.data.result;
  }

  return {
    async sendMessage(input) {
      if (!/^-?\d+$/.test(input.chatId)) {
        throw new TypeError("Telegram chat id must be a decimal string");
      }
      const replyMarkup =
        input.inlineKeyboard === undefined
          ? {}
          : {
              reply_markup: {
                inline_keyboard: input.inlineKeyboard.map((row) =>
                  row.map((button) => ({
                    text: button.text,
                    callback_data: button.callbackData,
                  })),
                ),
              },
            };
      const result = telegramSendMessageResultSchema.safeParse(
        await request("sendMessage", {
          chat_id: input.chatId,
          text: input.text,
          parse_mode: "HTML",
          disable_web_page_preview: true,
          ...replyMarkup,
        }),
      );
      if (!result.success) throw invalidResponse("sendMessage");
      return result.data.message_id;
    },

    async answerCallbackQuery(callbackQueryId, text) {
      const result = telegramAnswerCallbackQueryResultSchema.safeParse(
        await request("answerCallbackQuery", {
          callback_query_id: callbackQueryId,
          ...(text === undefined ? {} : { text }),
        }),
      );
      if (!result.success) throw invalidResponse("answerCallbackQuery");
    },
  };
}

export function verifyTelegramWebhookSecret(
  received: string | null | undefined,
  expected: string,
): boolean {
  if (received == null || received.length === 0 || expected.length === 0) {
    return false;
  }
  const receivedBytes = Buffer.from(received, "utf8");
  const expectedBytes = Buffer.from(expected, "utf8");
  return (
    receivedBytes.length === expectedBytes.length &&
    timingSafeEqual(receivedBytes, expectedBytes)
  );
}

export function escapeTelegramHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
