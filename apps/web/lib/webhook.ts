import type { Sql, TransactionSql } from "postgres";
import { it, type TelegramInlineKeyboard, type TelegramUpdate } from "@volantini-watch/shared";
import { profileByTelegramId } from "@volantini-watch/db";
import {
  handleOwnerCallback,
  handleOwnerMessage,
  handlePurchasedCallback,
  type BotMessageResponse,
} from "./bot";

export interface ProcessedWebhook {
  duplicate: boolean;
  message: BotMessageResponse | null;
  callbackAnswer: string | null;
}

function isOwnerUpdate(update: TelegramUpdate, ownerTelegramId: string): boolean {
  if (update.message) {
    return update.message.text !== undefined &&
      update.message.from?.id === ownerTelegramId &&
      update.message.chat.type === "private" &&
      update.message.chat.id === ownerTelegramId;
  }
  if (update.callback_query) {
    return update.callback_query.data !== undefined &&
      update.callback_query.from.id === ownerTelegramId &&
      update.callback_query.message?.chat.type === "private" &&
      update.callback_query.message.chat.id === ownerTelegramId;
  }
  return false;
}

async function persistResponse(
  sql: TransactionSql,
  updateId: string,
  ownerTelegramId: string,
  result: ProcessedWebhook,
): Promise<void> {
  const profile = await profileByTelegramId(sql, ownerTelegramId);
  if (!profile) return;
  if (result.message) {
    await sql`
      update processed_telegram_updates set
        user_id = ${profile.id}, response_kind = 'message', response_text = ${result.message.text},
        response_inline_keyboard = ${result.message.inlineKeyboard ? sql.json(result.message.inlineKeyboard) : null}
      where update_id = ${updateId} and (user_id is null or user_id = ${profile.id})
    `;
  } else if (result.callbackAnswer) {
    await sql`
      update processed_telegram_updates set
        user_id = ${profile.id}, response_kind = 'callback', response_text = ${result.callbackAnswer},
        response_inline_keyboard = null
      where update_id = ${updateId} and (user_id is null or user_id = ${profile.id})
    `;
  }
}

async function replayResponse(
  sql: TransactionSql,
  updateId: string,
  ownerTelegramId: string,
): Promise<ProcessedWebhook> {
  const profile = await profileByTelegramId(sql, ownerTelegramId);
  if (!profile) return { duplicate: true, message: null, callbackAnswer: null };
  const [row] = await sql<{
    response_kind: "message" | "callback" | null;
    response_text: string | null;
    response_inline_keyboard: TelegramInlineKeyboard | null;
  }[]>`
    select response_kind, response_text, response_inline_keyboard
    from processed_telegram_updates
    where update_id = ${updateId} and user_id = ${profile.id}
  `;
  if (row?.response_kind === "message" && row.response_text !== null) {
    return {
      duplicate: true,
      message: {
        text: row.response_text,
        ...(row.response_inline_keyboard ? { inlineKeyboard: row.response_inline_keyboard } : {}),
      },
      callbackAnswer: null,
    };
  }
  return {
    duplicate: true,
    message: null,
    callbackAnswer: row?.response_kind === "callback" ? row.response_text : null,
  };
}

export async function processTelegramUpdate(
  sql: Sql,
  update: TelegramUpdate,
  ownerTelegramId: string,
): Promise<ProcessedWebhook> {
  if (!isOwnerUpdate(update, ownerTelegramId)) {
    return { duplicate: false, message: null, callbackAnswer: null };
  }
  return sql.begin(async (transaction: TransactionSql) => {
    const claimed = await transaction<{ update_id: string }[]>`
      insert into processed_telegram_updates (update_id) values (${update.update_id})
      on conflict (update_id) do nothing
      returning update_id
    `;
    if (claimed.length === 0) return replayResponse(transaction, update.update_id, ownerTelegramId);
    let result: ProcessedWebhook;
    try {
      result = await transaction.savepoint(async (savepoint) => {
        if (update.message) {
          return {
            duplicate: false,
            message: await handleOwnerMessage(savepoint, update.message, ownerTelegramId),
            callbackAnswer: null,
          };
        }
        if (update.callback_query) {
          const callbackAnswer = update.callback_query.data?.startsWith("b:")
            ? await handlePurchasedCallback(savepoint, update.callback_query, ownerTelegramId)
            : await handleOwnerCallback(savepoint, update.callback_query, ownerTelegramId);
          return { duplicate: false, message: null, callbackAnswer };
        }
        return { duplicate: false, message: null, callbackAnswer: null };
      });
    } catch {
      // A failing handler must not poison the update transaction and block
      // later Telegram updates behind an endlessly retried webhook.
      result = update.message
        ? { duplicate: false, message: { text: it.invalidCommand }, callbackAnswer: null }
        : update.callback_query
          ? { duplicate: false, message: null, callbackAnswer: it.staleAction }
          : { duplicate: false, message: null, callbackAnswer: null };
    }
    await persistResponse(transaction, update.update_id, ownerTelegramId, result);
    return result;
  });
}
