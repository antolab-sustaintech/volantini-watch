import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sql } from "postgres";
import { it as italian, telegramUpdateSchema } from "@volantini-watch/shared";
import { createTestDatabase, type TestDatabase } from "../../../packages/db/src/test-utils.js";
import { processTelegramUpdate } from "./webhook.js";

const testUrl = process.env.TEST_DATABASE_URL;
const describeDatabase = testUrl ? describe : describe.skip;
let database: TestDatabase;
let sql: Sql;

function messageUpdate(updateId: number, telegramId: number, text: string, chatType = "private") {
  return telegramUpdateSchema.parse({
    update_id: updateId,
    message: {
      message_id: updateId,
      from: { id: telegramId },
      chat: { id: telegramId, type: chatType },
      text,
    },
  });
}

describeDatabase("Telegram webhook processing", () => {
  beforeAll(async () => {
    database = await createTestDatabase(testUrl!);
    sql = database.sql;
    await database.migrate();
  });

  afterAll(async () => {
    await database?.close();
  });

  it("silently ignores unknown users without creating profiles", async () => {
    const result = await processTelegramUpdate(sql, messageUpdate(1, 999, "/start"), "1001");
    expect(result.message).toBeNull();
    const profiles = await sql`select id from profiles`;
    expect(profiles).toHaveLength(0);
    const updates = await sql`select update_id from processed_telegram_updates`;
    expect(updates).toHaveLength(0);
  });

  it("tells the owner to start before using other commands", async () => {
    const result = await processTelegramUpdate(sql, messageUpdate(7, 1001, "/cap 00118"), "1001");
    expect(result.message?.text).toBe(italian.profileMissing);
    const profiles = await sql`select id from profiles`;
    expect(profiles).toHaveLength(0);
  });

  it("processes ordinary Telegram retries only once", async () => {
    const update = messageUpdate(2, 1001, "/start");
    const first = await processTelegramUpdate(sql, update, "1001");
    const retry = await processTelegramUpdate(sql, update, "1001");
    expect(first.message?.text).toBe(italian.start);
    expect(retry.duplicate).toBe(true);
    expect(retry.message?.text).toBe(italian.start);
    const profiles = await sql`select id from profiles`;
    expect(profiles).toHaveLength(1);
  });

  it("rejects non-private flows and stale callbacks without private changes", async () => {
    const group = await processTelegramUpdate(sql, messageUpdate(3, 1001, "/list", "group"), "1001");
    expect(group.message).toBeNull();
    const callback = telegramUpdateSchema.parse({
      update_id: 4,
      callback_query: {
        id: "synthetic-callback",
        from: { id: 1001 },
        message: {
          message_id: 4,
          from: { id: 777 },
          chat: { id: 1001, type: "private" },
        },
        data: "i:c:018f32b4-77f2-7d4a-b3f0-cde91c3256ab",
      },
    });
    const result = await processTelegramUpdate(sql, callback, "1001");
    expect(result.callbackAnswer).toBe(italian.staleAction);
    const malformedPurchase = telegramUpdateSchema.parse({
      update_id: 6,
      callback_query: {
        id: "malformed-purchase",
        from: { id: 1001 },
        message: {
          message_id: 6,
          from: { id: 777 },
          chat: { id: 1001, type: "private" },
        },
        data: "b:not-a-uuid",
      },
    });
    const purchaseResult = await processTelegramUpdate(sql, malformedPurchase, "1001");
    expect(purchaseResult.callbackAnswer).toBe(italian.staleAction);
    const watches = await sql`select id from watch_items`;
    expect(watches).toHaveLength(0);
  });

  it("creates structured watches atomically and does not duplicate them on retry", async () => {
    const update = messageUpdate(5, 1001, "/watch generic Synthetic category | eur_per_kg");
    const first = await processTelegramUpdate(sql, update, "1001");
    expect(first.message?.text).toContain(italian.watchCreated);
    const retry = await processTelegramUpdate(sql, update, "1001");
    expect(retry.duplicate).toBe(true);
    expect(retry.message?.text).toContain(italian.watchCreated);
    const watches = await sql`select id from watch_items`;
    expect(watches).toHaveLength(1);
  });
});
