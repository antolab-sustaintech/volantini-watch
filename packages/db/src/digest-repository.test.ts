import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Sql } from "postgres";
import type {
  TelegramClient,
  TelegramInlineKeyboard,
  TelegramSendMessageInput,
} from "@volantini-watch/shared";
import {
  countPendingDeliveries,
  createDailyDigest,
  sendPendingDigests,
} from "./digest-repository.js";
import { createTestDatabase, type TestDatabase } from "./test-utils.js";

const testUrl = process.env.TEST_DATABASE_URL;
const describeDatabase = testUrl ? describe : describe.skip;
const digestDate = "2026-12-10";

let database: TestDatabase;
let sql: Sql;
let fixtureSequence = 0;

interface Fixture {
  userId: string;
  chatId: string;
  watchId: string;
  storeId: string;
  sourceUrl: string;
  sourceId: string;
  okCheckId: string;
  failedCheckId: string;
  offerIds: string[];
  matchIds: string[];
  alertIds: string[];
}

interface DeliveryRecord {
  id: string;
  sequence: number;
  message_text: string;
  inline_keyboard: TelegramInlineKeyboard;
  status: "pending" | "sent";
  telegram_message_id: string | null;
  attempt_count: number;
  last_attempt_at: unknown;
  last_error: string | null;
  sent_at: unknown;
}

function mockTelegram(send: (input: TelegramSendMessageInput) => Promise<string>) {
  const sendMessage = vi.fn(send);
  const client: TelegramClient = {
    sendMessage,
    answerCallbackQuery: vi.fn(async () => {}),
  };
  return { client, sendMessage };
}

async function seedFixture(itemCount = 1): Promise<Fixture> {
  fixtureSequence += 1;
  const sequence = fixtureSequence;
  const sourceId = `digest-source-${sequence}`;
  const chatId = String(20000 + sequence);
  const sourceUrl = `https://example.invalid/digest/${sequence}`;

  const [profile] = await sql<{ id: string }[]>`
    insert into profiles (telegram_user_id, telegram_chat_id)
    values (${chatId}, ${chatId}) returning id
  `;
  await sql`
    insert into sources (id, terms_status, display_name)
    values (${sourceId}, 'terms_not_found', 'Synthetic digest market')
  `;
  const [store] = await sql<{ id: string }[]>`
    insert into stores (source_id, external_id, name, lat, lon)
    values (${sourceId}, 'STORE', 'Synthetic digest store', 45, 9) returning id
  `;
  const [publication] = await sql<{ id: string }[]>`
    insert into publications (source_id, store_id, external_id, title, source_url)
    values (${sourceId}, ${store!.id}, 'PUBLICATION', 'Synthetic digest publication', ${sourceUrl})
    returning id
  `;
  const [okCheck] = await sql<{ id: string }[]>`
    insert into source_checks (source_id, status, finished_at, offers_seen)
    values (${sourceId}, 'ok', now(), ${itemCount}) returning id
  `;
  const [failedCheck] = await sql<{ id: string }[]>`
    insert into source_checks (source_id, status, finished_at, error_summary)
    values (${sourceId}, 'failed', now(), 'Synthetic source failure') returning id
  `;
  const [product] = await sql<{ id: string }[]>`
    insert into products (
      category, category_key, brand, brand_key, product_line, product_line_key,
      variant, variant_key, facets, comparison_unit, identity_key
    ) values (
      'Detersivi', 'detersivi', 'Marca Sintetica', 'marca sintetica',
      'Linea Test', 'linea test', 'Originale', 'originale',
      '{}'::jsonb, 'eur_per_l', ${`digest-product-${sequence}`}
    ) returning id
  `;
  const rawTitle = `Detersivo <Test> & ${"X".repeat(260)}`;
  const [alias] = await sql<{ id: string }[]>`
    insert into product_aliases (
      source_id, product_code, raw_title, product_id, confirmed_at
    ) values (
      ${sourceId}, 'SYNTHETIC', ${rawTitle}, ${product!.id}, now()
    ) returning id
  `;
  const [watch] = await sql<{ id: string }[]>`
    insert into watch_items (
      user_id, match_basis, product_id, facets, comparison_unit, recurrence, discovery_policy
    ) values (
      ${profile!.id}, 'exact', ${product!.id}, '{}'::jsonb, 'eur_per_l', 'one_time', 'strict'
    ) returning id
  `;

  const offerIds: string[] = [];
  const matchIds: string[] = [];
  const alertIds: string[] = [];
  for (let index = 0; index < itemCount; index += 1) {
    const [offer] = await sql<{ id: string }[]>`
      insert into offers (
        publication_id, product_alias_id, source_offer_id, product_code, raw_title,
        base_price_cents, promo_price_cents, effective_total_price_cents,
        effective_unit_price, unit_price_unit, paid_quantity, received_quantity,
        conditions, valid_from, valid_to, offer_key
      ) values (
        ${publication!.id}, ${alias!.id}, ${`OFFER-${index}`}, 'SYNTHETIC',
        ${`${rawTitle} ${index}`}, 399, 299, 299, 0.598, 'eur_per_l', 2, 3,
        ${sql.json(["Carta fedeltà obbligatoria", "Massimo 3 confezioni"])},
        '2026-12-10', '2026-12-16', ${`offer-key-${index}`}
      ) returning id
    `;
    const [match] = await sql<{ id: string }[]>`
      insert into watch_matches (
        user_id, watch_id, offer_id, outcome, target_met, evidence_code, eligible_store_count
      ) values (
        ${profile!.id}, ${watch!.id}, ${offer!.id}, 'direct', true,
        'synthetic_exact_identity', 1
      ) returning id
    `;
    const [alert] = await sql<{ id: string }[]>`
      insert into alert_events (
        user_id, watch_id, match_id, commercial_key, scope_key,
        effective_unit_price, effective_total_price_cents, valid_from, valid_to
      ) values (
        ${profile!.id}, ${watch!.id}, ${match!.id}, ${`commercial-${index}`},
        ${`stores:${JSON.stringify([store!.id])}`},
        0.598, 299, '2026-12-10', '2026-12-16'
      ) returning id
    `;
    offerIds.push(offer!.id);
    matchIds.push(match!.id);
    alertIds.push(alert!.id);
  }

  return {
    userId: profile!.id,
    chatId,
    watchId: watch!.id,
    storeId: store!.id,
    sourceUrl,
    sourceId,
    okCheckId: okCheck!.id,
    failedCheckId: failedCheck!.id,
    offerIds,
    matchIds,
    alertIds,
  };
}

async function createFixtureDigest(fixture: Fixture) {
  const result = await createDailyDigest(sql, {
    userId: fixture.userId,
    digestDate,
    sourceCheckIds: [fixture.okCheckId, fixture.failedCheckId],
  });
  if (!result.digestId) throw new Error("Expected a digest to be created");
  return { ...result, digestId: result.digestId };
}

async function deliveriesFor(userId: string): Promise<DeliveryRecord[]> {
  return sql<DeliveryRecord[]>`
    select id, sequence, message_text, inline_keyboard, status, telegram_message_id,
      attempt_count, last_attempt_at, last_error, sent_at
    from digest_deliveries where user_id = ${userId} order by sequence, id
  `;
}

describeDatabase("digest repository", () => {
  beforeAll(async () => {
    database = await createTestDatabase(testUrl!);
    sql = database.sql;
    await database.migrate();
  });

  afterAll(async () => {
    await database?.close();
  });

  it("persists one logical digest per user/Rome date, its items, chunks, links, and rerun idempotency", async () => {
    const fixture = await seedFixture(8);
    const created = await createFixtureDigest(fixture);

    expect(created).toMatchObject({ created: true, alertCount: 8 });
    expect(created.deliveryCount).toBe(8);

    const [digest] = await sql<{ id: string; user_id: string; digest_date: string; status: string }[]>`
      select id, user_id, digest_date::text as digest_date, status from digests where id = ${created.digestId}
    `;
    expect(digest).toMatchObject({
      id: created.digestId,
      user_id: fixture.userId,
      digest_date: digestDate,
      status: "pending",
    });

    const items = await sql<{ alert_event_id: string; position: number }[]>`
      select alert_event_id, position from digest_items
      where digest_id = ${created.digestId} and user_id = ${fixture.userId}
      order by position
    `;
    expect(items.map((item) => item.position)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(new Set(items.map((item) => item.alert_event_id))).toEqual(new Set(fixture.alertIds));

    const deliveries = await deliveriesFor(fixture.userId);
    expect(deliveries).toHaveLength(created.deliveryCount);
    expect(deliveries.map((delivery) => delivery.sequence)).toEqual(
      deliveries.map((_, sequence) => sequence),
    );
    expect(deliveries.every((delivery) => delivery.status === "pending")).toBe(true);
    expect(deliveries.every((delivery) => delivery.attempt_count === 0)).toBe(true);
    expect(deliveries[0]?.message_text).toContain(`<b>Volantini Watch — ${digestDate}</b>`);
    expect(deliveries.slice(1).every((delivery) =>
      !delivery.message_text.includes(`Volantini Watch — ${digestDate}`)
    )).toBe(true);
    expect(deliveries.every((delivery) => delivery.inline_keyboard.length === 1)).toBe(true);

    const messageText = deliveries.map((delivery) => delivery.message_text).join("\n");
    expect(messageText).toContain("Corrispondenze dirette");
    expect(messageText).toContain("Detersivo &lt;Test&gt; &amp;");
    expect(messageText).not.toContain("<a href=");
    expect(messageText).not.toContain(fixture.sourceUrl);
    expect(messageText).toContain("<b>Totale: 2,99 €</b> 🎯");
    expect(messageText).toContain("0,5980 EUR/L");
    expect(messageText).toContain("Quantità: paghi 2, ricevi 3");
    expect(messageText).toContain("Condizione: Carta fedeltà obbligatoria");
    expect(messageText).toContain("Condizione: Massimo 3 confezioni");
    expect(messageText).toContain("Validità: 2026-12-10 – 2026-12-16");
    expect(messageText).toContain("Supermercato: Synthetic digest market");
    expect(messageText).not.toContain("Synthetic digest store");
    expect(messageText).not.toContain("Negozi");
    expect(deliveries[0]?.message_text).toContain(
      `⚠️ Copertura fonti: ${fixture.sourceId}: failed`,
    );
    expect(messageText).not.toContain(`${fixture.sourceId}: ok`);
    const callbackData = deliveries
      .flatMap((delivery) => delivery.inline_keyboard)
      .flat()
      .map((button) => button.callbackData)
      .sort();
    expect(callbackData).toEqual(fixture.matchIds.map((matchId) => `b:${matchId}`).sort());

    const sourceChecks = await sql<{ check_id: string }[]>`
      select check_id from digest_source_checks
      where digest_id = ${created.digestId} and user_id = ${fixture.userId}
    `;
    expect(new Set(sourceChecks.map((check) => check.check_id))).toEqual(
      new Set([fixture.okCheckId, fixture.failedCheckId]),
    );

    const repeated = await createDailyDigest(sql, {
      userId: fixture.userId,
      digestDate,
      sourceCheckIds: [fixture.okCheckId],
    });
    expect(repeated).toEqual({
      digestId: created.digestId,
      created: false,
      alertCount: 0,
      deliveryCount: 0,
    });
    expect(await sql<{ id: string }[]>`select id from digests where user_id = ${fixture.userId}`).toHaveLength(1);
    expect(await sql`select alert_event_id from digest_items where digest_id = ${created.digestId}`).toHaveLength(8);
    expect(await deliveriesFor(fixture.userId)).toEqual(deliveries);
    expect(await sql`select check_id from digest_source_checks where digest_id = ${created.digestId}`).toHaveLength(2);
  });

  it("sends persisted chunks with a mocked client and an ordinary retry sends nothing", async () => {
    const fixture = await seedFixture();
    const created = await createFixtureDigest(fixture);
    const [before] = await deliveriesFor(fixture.userId);
    const { client, sendMessage } = mockTelegram(async () => "9001");

    await expect(sendPendingDigests(sql, fixture.userId, client)).resolves.toEqual({
      sent: 1,
      pending: 0,
    });
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith({
      chatId: fixture.chatId,
      text: before!.message_text,
      inlineKeyboard: before!.inline_keyboard,
    });

    const [after] = await deliveriesFor(fixture.userId);
    expect(after).toMatchObject({
      id: before!.id,
      status: "sent",
      telegram_message_id: "9001",
      attempt_count: 1,
      last_error: null,
    });
    expect(after?.last_attempt_at).not.toBeNull();
    expect(after?.sent_at).not.toBeNull();
    const [digest] = await sql<{ status: string; sent_at: unknown }[]>`
      select status, sent_at from digests where id = ${created.digestId}
    `;
    expect(digest?.status).toBe("sent");
    expect(digest?.sent_at).not.toBeNull();

    await expect(sendPendingDigests(sql, fixture.userId, client)).resolves.toEqual({
      sent: 0,
      pending: 0,
    });
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(await countPendingDeliveries(sql, fixture.userId)).toBe(0);
  });

  it("reconciles a fully delivered but still-pending parent digest on a later run", async () => {
    const fixture = await seedFixture();
    const created = await createFixtureDigest(fixture);
    await sql`
      update digest_deliveries set status = 'sent', sent_at = now()
      where digest_id = ${created.digestId} and user_id = ${fixture.userId}
    `;
    const { client, sendMessage } = mockTelegram(async () => "unused");
    await expect(sendPendingDigests(sql, fixture.userId, client)).resolves.toEqual({
      sent: 0,
      pending: 0,
    });
    expect(sendMessage).not.toHaveBeenCalled();
    const [digest] = await sql<{ status: string; sent_at: unknown }[]>`
      select status, sent_at from digests where id = ${created.digestId}
    `;
    expect(digest?.status).toBe("sent");
    expect(digest?.sent_at).not.toBeNull();
  });

  it("atomically claims pending chunks across overlapping scanner runs", async () => {
    const fixture = await seedFixture();
    await createFixtureDigest(fixture);
    let releaseSend: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      releaseSend = resolve;
    });
    const { client, sendMessage } = mockTelegram(async () => {
      await gate;
      return "claimed-once";
    });
    const first = sendPendingDigests(sql, fixture.userId, client);
    await vi.waitFor(() => expect(sendMessage).toHaveBeenCalledTimes(1));
    await expect(sendPendingDigests(sql, fixture.userId, client)).resolves.toEqual({
      sent: 0,
      pending: 1,
    });
    releaseSend?.();
    await expect(first).resolves.toEqual({ sent: 1, pending: 0 });
    expect(sendMessage).toHaveBeenCalledTimes(1);
  });

  it("keeps a failed Telegram send pending with its error and without a sent marker", async () => {
    const fixture = await seedFixture();
    const created = await createFixtureDigest(fixture);
    const { client, sendMessage } = mockTelegram(async () => {
      throw new Error("Synthetic Telegram outage");
    });

    await expect(sendPendingDigests(sql, fixture.userId, client)).rejects.toThrow(
      "Synthetic Telegram outage",
    );
    expect(sendMessage).toHaveBeenCalledTimes(1);
    const [delivery] = await deliveriesFor(fixture.userId);
    expect(delivery).toMatchObject({
      status: "pending",
      telegram_message_id: null,
      attempt_count: 1,
      last_error: "Synthetic Telegram outage",
      sent_at: null,
    });
    expect(delivery?.last_attempt_at).not.toBeNull();
    expect(await countPendingDeliveries(sql, fixture.userId)).toBe(1);
    const [digest] = await sql<{ status: string; sent_at: unknown }[]>`
      select status, sent_at from digests where id = ${created.digestId}
    `;
    expect(digest).toMatchObject({ status: "pending", sent_at: null });
  });

  it("allows a duplicate after a crash between Telegram send and sent marking, without losing the pending item", async () => {
    const fixture = await seedFixture();
    const created = await createFixtureDigest(fixture);
    const { client, sendMessage } = mockTelegram(async () => `crash-${sendMessage.mock.calls.length}`);

    await sql.unsafe(`
      create function digest_test_crash_after_send() returns trigger
      language plpgsql
      as $$
      begin
        if new.status = 'sent' and old.status = 'pending' then
          raise exception 'simulated crash after send before mark';
        end if;
        return new;
      end;
      $$
    `);
    await sql`
      create trigger digest_test_crash_after_send
      before update on digest_deliveries
      for each row execute function digest_test_crash_after_send()
    `;
    try {
      await expect(sendPendingDigests(sql, fixture.userId, client)).rejects.toThrow(
        "simulated crash after send before mark",
      );
    } finally {
      await sql`drop trigger if exists digest_test_crash_after_send on digest_deliveries`;
      await sql`drop function if exists digest_test_crash_after_send()`;
    }

    expect(sendMessage).toHaveBeenCalledTimes(1);
    const [afterCrash] = await deliveriesFor(fixture.userId);
    expect(afterCrash).toMatchObject({
      status: "pending",
      telegram_message_id: null,
      attempt_count: 1,
      last_error: "simulated crash after send before mark",
      sent_at: null,
    });
    expect(await countPendingDeliveries(sql, fixture.userId)).toBe(1);
    const [pendingDigest] = await sql<{ status: string }[]>`
      select status from digests where id = ${created.digestId}
    `;
    expect(pendingDigest?.status).toBe("pending");

    await expect(sendPendingDigests(sql, fixture.userId, client)).resolves.toEqual({
      sent: 1,
      pending: 0,
    });
    expect(sendMessage).toHaveBeenCalledTimes(2);
    expect(sendMessage.mock.calls[1]?.[0]).toEqual(sendMessage.mock.calls[0]?.[0]);
    const [afterRetry] = await deliveriesFor(fixture.userId);
    expect(afterRetry).toMatchObject({
      status: "sent",
      telegram_message_id: "crash-2",
      attempt_count: 2,
      last_error: null,
    });
  });

  it("scopes same-date digests and pending sends to the requested user", async () => {
    const first = await seedFixture();
    const second = await seedFixture();
    const firstDigest = await createFixtureDigest(first);
    const secondDigest = await createFixtureDigest(second);
    expect(secondDigest.digestId).not.toBe(firstDigest.digestId);

    const { client, sendMessage } = mockTelegram(async () => "first-user-message");
    await expect(sendPendingDigests(sql, first.userId, client)).resolves.toEqual({
      sent: 1,
      pending: 0,
    });
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage.mock.calls[0]?.[0].chatId).toBe(first.chatId);
    const sentCallbacks = (sendMessage.mock.calls[0]?.[0].inlineKeyboard ?? [])
      .flat()
      .map((button) => button.callbackData);
    expect(sentCallbacks).toContain(`b:${first.matchIds[0]}`);
    expect(sentCallbacks).not.toContain(`b:${second.matchIds[0]}`);
    expect(await countPendingDeliveries(sql, first.userId)).toBe(0);
    expect(await countPendingDeliveries(sql, second.userId)).toBe(1);

    const [otherDigest] = await sql<{ status: string }[]>`
      select status from digests where id = ${secondDigest.digestId} and user_id = ${second.userId}
    `;
    expect(otherDigest?.status).toBe("pending");
  });
});
