import type { Sql, TransactionSql } from "postgres";

type QuerySql = Sql | TransactionSql;
import {
  renderDigest,
  type DigestOfferItem,
  type TelegramClient,
  type TelegramInlineKeyboard,
} from "@volantini-watch/shared";
import { getProfile } from "./owner-repository.js";

interface DigestItemRow {
  alert_event_id: string;
  match_id: string;
  watch_id: string;
  match_basis: "exact" | "brand" | "generic";
  outcome: "direct" | "needs_verification" | "alternative";
  raw_title: string;
  brand: string | null;
  effective_total_price_cents: number | null;
  promo_price_cents: number | null;
  base_price_cents: number;
  effective_unit_price: string | null;
  unit_price_unit: DigestOfferItem["unitPriceUnit"];
  paid_quantity: number | null;
  received_quantity: number | null;
  conditions: string[];
  valid_from: string | null;
  valid_to: string | null;
  source_url: string;
  target_met: boolean | null;
  recurrence: "recurring" | "one_time";
  eligible_store_count: number;
  scope_key: string;
  promoted_from_alternative: boolean;
}

function scopeStoreIds(scopeKey: string): string[] {
  if (!scopeKey.startsWith("stores:")) return [];
  try {
    const parsed: unknown = JSON.parse(scopeKey.slice("stores:".length));
    return Array.isArray(parsed)
      ? parsed.filter((value): value is string => typeof value === "string")
      : [];
  } catch {
    return [];
  }
}

function mapDigestItem(row: DigestItemRow, eligibleStoreNames: string[] = []): DigestOfferItem {
  return {
    alertEventId: row.alert_event_id,
    matchId: row.match_id,
    watchId: row.watch_id,
    matchBasis: row.match_basis,
    outcome: row.outcome,
    rawTitle: row.raw_title,
    brand: row.brand,
    effectiveTotalPriceCents: row.effective_total_price_cents,
    promoPriceCents: row.promo_price_cents,
    basePriceCents: row.base_price_cents,
    effectiveUnitPrice: row.effective_unit_price === null ? null : Number(row.effective_unit_price),
    unitPriceUnit: row.unit_price_unit,
    paidQuantity: row.paid_quantity,
    receivedQuantity: row.received_quantity,
    conditions: row.conditions,
    validFrom: row.valid_from,
    validTo: row.valid_to,
    sourceUrl: row.source_url,
    targetMet: row.target_met,
    oneTime: row.recurrence === "one_time",
    eligibleStoreCount: row.eligible_store_count,
    eligibleStoreNames,
    promotedFromAlternative: row.promoted_from_alternative,
  };
}

async function unassignedAlertItems(sql: QuerySql, userId: string): Promise<DigestOfferItem[]> {
  const rows = await sql<DigestItemRow[]>`
    select ae.id as alert_event_id, m.id as match_id, w.id as watch_id,
      w.match_basis, m.outcome, o.raw_title, p.brand,
      o.effective_total_price_cents, o.promo_price_cents, o.base_price_cents,
      o.effective_unit_price, o.unit_price_unit, o.paid_quantity, o.received_quantity,
      o.conditions, o.valid_from::text as valid_from, o.valid_to::text as valid_to, publication.source_url,
      m.target_met, w.recurrence, m.eligible_store_count, ae.scope_key, m.promoted_from_alternative
    from alert_events ae
    join watch_matches m on m.id = ae.match_id and m.user_id = ae.user_id
    join watch_items w on w.id = ae.watch_id and w.user_id = ae.user_id
    join offers o on o.id = m.offer_id
    join publications publication on publication.id = o.publication_id
    join product_aliases pa on pa.id = o.product_alias_id
    left join products p on p.id = pa.product_id
    where ae.user_id = ${userId}
      and not exists (
        select 1 from digest_items di where di.alert_event_id = ae.id and di.user_id = ae.user_id
      )
    order by case m.outcome when 'direct' then 0 when 'needs_verification' then 1 else 2 end,
      ae.created_at, ae.id
  `;
  const storeIds = [...new Set(rows.flatMap((row) => scopeStoreIds(row.scope_key)))];
  const storeRows = storeIds.length === 0
    ? []
    : await sql<{ id: string; name: string; city: string | null }[]>`
        select id, name, city from stores where id in ${sql(storeIds)}
      `;
  const storeNames = new Map(
    storeRows.map((store) => [
      store.id,
      store.city ? `${store.name} (${store.city})` : store.name,
    ]),
  );
  return rows.map((row) =>
    mapDigestItem(
      row,
      scopeStoreIds(row.scope_key)
        .map((storeId) => storeNames.get(storeId))
        .filter((name): name is string => name !== undefined),
    ));
}

export async function coverageWarnings(sql: QuerySql, checkIds: string[]): Promise<string[]> {
  if (checkIds.length === 0) return [];
  const rows = await sql<{ source_id: string; status: string }[]>`
    select source_id, status from source_checks
    where id in ${sql(checkIds)} and status <> 'ok'
    order by source_id
  `;
  return rows.map((row) => `${row.source_id}: ${row.status}`);
}

export interface DigestCreationResult {
  digestId: string | null;
  created: boolean;
  alertCount: number;
  deliveryCount: number;
}

export async function createDailyDigest(
  sql: Sql,
  input: { userId: string; digestDate: string; sourceCheckIds: string[] },
): Promise<DigestCreationResult> {
  return sql.begin(async (transaction) => {
    await transaction`select pg_advisory_xact_lock(hashtext(${input.userId}))`;
    const [existing] = await transaction<{ id: string }[]>`
      select id from digests where user_id = ${input.userId} and digest_date = ${input.digestDate}
    `;
    if (existing) return { digestId: existing.id, created: false, alertCount: 0, deliveryCount: 0 };
    const items = await unassignedAlertItems(transaction, input.userId);
    if (items.length === 0) return { digestId: null, created: false, alertCount: 0, deliveryCount: 0 };
    const warnings = await coverageWarnings(transaction, input.sourceCheckIds);
    const drafts = renderDigest(items, input.digestDate, warnings);
    const [digest] = await transaction<{ id: string }[]>`
      insert into digests (user_id, digest_date) values (${input.userId}, ${input.digestDate}) returning id
    `;
    if (!digest) throw new Error("Failed to create digest");
    for (const [position, item] of items.entries()) {
      await transaction`
        insert into digest_items (digest_id, user_id, alert_event_id, position)
        values (${digest.id}, ${input.userId}, ${item.alertEventId}, ${position})
      `;
    }
    for (const draft of drafts) {
      await transaction`
        insert into digest_deliveries (digest_id, user_id, sequence, message_text, inline_keyboard)
        values (
          ${digest.id}, ${input.userId}, ${draft.sequence}, ${draft.text}, ${transaction.json(draft.inlineKeyboard)}
        )
      `;
    }
    for (const checkId of input.sourceCheckIds) {
      await transaction`
        insert into digest_source_checks (digest_id, user_id, check_id)
        values (${digest.id}, ${input.userId}, ${checkId})
      `;
    }
    return { digestId: digest.id, created: true, alertCount: items.length, deliveryCount: drafts.length };
  });
}

interface DeliveryRow {
  id: string;
  digest_id: string;
  message_text: string;
  inline_keyboard: TelegramInlineKeyboard;
  claim_token: string;
}

async function claimNextDelivery(sql: Sql, userId: string): Promise<DeliveryRow | null> {
  return sql.begin(async (transaction) => {
    const [candidate] = await transaction<{ id: string }[]>`
      select d.id from digest_deliveries d
      join digests g on g.id = d.digest_id and g.user_id = d.user_id
      where d.user_id = ${userId} and d.status = 'pending'
        and (d.claimed_at is null or d.claimed_at < now() - interval '10 minutes')
      order by g.digest_date, d.sequence, d.id
      for update of d skip locked
      limit 1
    `;
    if (!candidate) return null;
    const [claimed] = await transaction<DeliveryRow[]>`
      update digest_deliveries d set
        claimed_at = now(), claim_token = gen_random_uuid(),
        attempt_count = attempt_count + 1, last_attempt_at = now(), last_error = null
      where d.id = ${candidate.id} and d.user_id = ${userId} and d.status = 'pending'
      returning d.id, d.digest_id, d.message_text, d.inline_keyboard, d.claim_token
    `;
    return claimed ?? null;
  });
}

export async function countPendingDeliveries(sql: QuerySql, userId: string): Promise<number> {
  const [row] = await sql<{ count: number }[]>`
    select count(*)::int as count from digest_deliveries where user_id = ${userId} and status = 'pending'
  `;
  return row?.count ?? 0;
}

export async function sendPendingDigests(
  sql: Sql,
  userId: string,
  client: TelegramClient,
): Promise<{ sent: number; pending: number }> {
  const profile = await getProfile(sql, userId);
  if (!profile) return { sent: 0, pending: 0 };
  await sql`
    update digests g set status = 'sent', sent_at = coalesce(g.sent_at, now())
    where g.user_id = ${userId} and g.status = 'pending'
      and exists (
        select 1 from digest_deliveries d where d.digest_id = g.id and d.user_id = g.user_id
      )
      and not exists (
        select 1 from digest_deliveries d
        where d.digest_id = g.id and d.user_id = g.user_id and d.status = 'pending'
      )
  `;
  let sent = 0;
  while (true) {
    const delivery = await claimNextDelivery(sql, userId);
    if (!delivery) break;
    try {
      const messageId = await client.sendMessage({
        chatId: profile.telegramChatId,
        text: delivery.message_text,
        inlineKeyboard: delivery.inline_keyboard,
      });
      const marked = await sql.begin(async (transaction) => {
        const updated = await transaction<{ id: string }[]>`
          update digest_deliveries set
            status = 'sent', telegram_message_id = ${messageId}, sent_at = now(), last_error = null,
            claimed_at = null, claim_token = null
          where id = ${delivery.id} and user_id = ${userId} and claim_token = ${delivery.claim_token}
          returning id
        `;
        if (updated.length === 0) return false;
        await transaction`
          update digests g set status = 'sent', sent_at = now()
          where g.id = ${delivery.digest_id} and g.user_id = ${userId}
            and not exists (
              select 1 from digest_deliveries d
              where d.digest_id = g.id and d.user_id = g.user_id and d.status = 'pending'
            )
        `;
        return true;
      });
      if (!marked) throw new Error("Telegram delivery claim expired before completion");
      sent += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Telegram delivery failed";
      await sql`
        update digest_deliveries set
          last_error = ${message.slice(0, 500)}, claimed_at = null, claim_token = null
        where id = ${delivery.id} and user_id = ${userId} and claim_token = ${delivery.claim_token}
      `;
      throw error;
    }
  }
  const [remaining] = await sql<{ count: number }[]>`
    select count(*)::int as count from digest_deliveries where user_id = ${userId} and status = 'pending'
  `;
  return { sent, pending: remaining?.count ?? 0 };
}
