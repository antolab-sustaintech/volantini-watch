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

  it("rejects malformed /offers ids without blocking later updates", async () => {
    const missing = await processTelegramUpdate(sql, messageUpdate(60, 1001, "/offers"), "1001");
    expect(missing.message?.text).toBe(italian.invalidCommand);
    const malformed = await processTelegramUpdate(
      sql,
      messageUpdate(61, 1001, "/offers not-a-uuid"),
      "1001",
    );
    expect(malformed.message?.text).toBe(italian.invalidCommand);
    const next = await processTelegramUpdate(sql, messageUpdate(62, 1001, "/list"), "1001");
    expect(next.message?.text).toBeDefined();
    const processed = await sql<{ update_id: string }[]>`
      select update_id::text from processed_telegram_updates where update_id in (60, 61, 62)
    `;
    expect(processed).toHaveLength(3);
  });

  it("refreshes matches from stored offers when /offers is requested", async () => {
    await processTelegramUpdate(sql, messageUpdate(8, 1001, "/start"), "1001");
    const sourceId = "webhook-generic-source";
    await sql`
      insert into sources (id, terms_status, display_name)
      values (${sourceId}, 'terms_not_found', 'Synthetic chain')
      on conflict (id) do nothing
    `;
    await sql`
      insert into cap_centroids (cap, lat, lon) values ('00000', 45, 9)
      on conflict (cap) do nothing
    `;
    await sql`
      update profiles set cap = '00000' where telegram_user_id = '1001'
    `;
    const [store] = await sql<{ id: string }[]>`
      insert into stores (source_id, external_id, name, city, lat, lon)
      values (
        ${sourceId}, 'WEBHOOK-STORE', 'Synthetic webhook store', 'Synthetic city', 45.01, 9
      ) returning id
    `;
    const [publication] = await sql<{ id: string }[]>`
      insert into publications (source_id, store_id, external_id, title, source_url)
      values (
        ${sourceId}, ${store!.id}, 'WEBHOOK-PUB', 'Synthetic publication',
        'https://example.invalid/webhook-publication'
      ) returning id
    `;
    const [alias] = await sql<{ id: string }[]>`
      insert into product_aliases (source_id, product_code, raw_title)
      values (${sourceId}, 'WEBHOOK-ITEM', 'Synthetic stored category offer 500 g')
      returning id
    `;
    const [offer] = await sql<{ id: string }[]>`
      insert into offers (
        publication_id, product_alias_id, source_offer_id, product_code, raw_title,
        base_price_cents, effective_total_price_cents, offer_key, valid_from, valid_to
      ) values (
        ${publication!.id}, ${alias!.id}, 'WEBHOOK-OFFER', 'WEBHOOK-ITEM',
        'Synthetic stored category offer 500 g', 199, 199, 'webhook-offer-key',
        '2020-01-01', '2099-12-31'
      ) returning id
    `;
    await sql`
      insert into offer_stores (offer_id, store_id) values (${offer!.id}, ${store!.id})
    `;
    const [secondStore] = await sql<{ id: string }[]>`
      insert into stores (source_id, external_id, name, city, lat, lon)
      values (
        ${sourceId}, 'WEBHOOK-STORE-TWO', 'Synthetic webhook store two', 'Synthetic city two', 45.02, 9.01
      ) returning id
    `;
    const [secondPublication] = await sql<{ id: string }[]>`
      insert into publications (source_id, store_id, external_id, title, source_url)
      values (
        ${sourceId}, ${secondStore!.id}, 'WEBHOOK-PUB-TWO', 'Synthetic publication two',
        'https://example.invalid/webhook-publication-two'
      ) returning id
    `;
    const [secondOffer] = await sql<{ id: string }[]>`
      insert into offers (
        publication_id, product_alias_id, source_offer_id, product_code, raw_title,
        base_price_cents, effective_total_price_cents, offer_key, valid_from, valid_to
      ) values (
        ${secondPublication!.id}, ${alias!.id}, 'WEBHOOK-OFFER-TWO', 'WEBHOOK-ITEM',
        'Synthetic stored category offer 500 g', 199, 199, 'webhook-offer-key-two',
        '2020-01-01', '2099-12-31'
      ) returning id
    `;
    await sql`
      insert into offer_stores (offer_id, store_id) values (${secondOffer!.id}, ${secondStore!.id})
    `;

    const created = await processTelegramUpdate(
      sql,
      messageUpdate(50, 1001, "/watch generic Synthetic stored category | eur_per_kg --location anywhere"),
      "1001",
    );
    expect(created.message?.text).toContain(italian.watchCreated);
    const [watch] = await sql<{ id: string }[]>`
      select id from watch_items where category_key = 'synthetic stored category' limit 1
    `;
    expect(watch).toBeDefined();

    const offers = await processTelegramUpdate(
      sql,
      messageUpdate(51, 1001, `/offers ${watch!.id}`),
      "1001",
    );
    expect(offers.message?.text.split("Synthetic stored category offer 500 g")).toHaveLength(2);
    expect(offers.message?.text).toContain("[direct]");
    expect(offers.message?.text).toContain("— Synthetic chain");
    expect(offers.message?.text).not.toContain("Negozi");
    expect(offers.message?.text).not.toContain("Synthetic webhook store");
    expect(offers.message?.text).not.toContain("Synthetic city");
    expect(offers.message?.text).not.toContain(" km");
    expect(offers.message?.text).not.toContain("<a href=");
  });
});
