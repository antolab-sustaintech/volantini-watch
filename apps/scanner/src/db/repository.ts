import type { Sql } from "postgres";
import { titleVariantOfferKey } from "@volantini-watch/shared";
import type { SourceBootstrap } from "../config.js";

export interface StoreRecord {
  sourceId: string;
  externalId: string;
  name: string;
  description: string | null;
  city: string | null;
  province: string | null;
  cap: string | null;
  lat: number;
  lon: number;
  isClosed: boolean;
}

export interface PublicationRecord {
  sourceId: string;
  storeId: string;
  externalId: string;
  slug: string | null;
  title: string;
  sourceUrl: string;
  validFrom: string | null;
  validTo: string | null;
}

export interface OfferRecord {
  publicationId: string;
  storeId: string;
  sourceOfferId: string;
  productCode: string;
  rawTitle: string;
  basePriceCents: number;
  promoPriceCents: number | null;
  effectiveTotalPriceCents: number | null;
  originalTotalPriceCents: number | null;
  effectiveUnitPrice: number | null;
  unitPriceUnit: string | null;
  quantity: number | null;
  quantityUnit: string | null;
  packCount: number | null;
  totalBaseQuantity: number | null;
  mechanicCode: string | null;
  paidQuantity: number | null;
  receivedQuantity: number | null;
  isOrganic: boolean | null;
  isWholemeal: boolean | null;
  conditions: string[];
  validFrom: string | null;
  validTo: string | null;
  offerKey: string;
}

export async function ensureSource(sql: Sql, sourceId: string): Promise<void> {
  await sql`
    insert into sources (id, enabled, terms_status)
    values (${sourceId}, false, 'terms_not_found')
    on conflict (id) do nothing
  `;
}

export async function setSourceEnabled(sql: Sql, sourceId: string, enabled: boolean): Promise<void> {
  await sql`update sources set enabled = ${enabled} where id = ${sourceId}`;
}

export async function readSourceConfig(
  sql: Sql,
  sourceId: string,
): Promise<SourceBootstrap | null> {
  const [row] = await sql<{
    base_url: string | null;
    enabled: boolean;
    terms_status: SourceBootstrap["termsStatus"];
  }[]>`
    select base_url, enabled, terms_status from sources where id = ${sourceId}
  `;
  if (!row) return null;
  return { baseUrl: row.base_url, enabled: row.enabled, termsStatus: row.terms_status };
}

export async function configureSource(
  sql: Sql,
  input: { sourceId: string; baseUrl: string; termsStatus: SourceBootstrap["termsStatus"]; enabled: boolean },
): Promise<void> {
  await sql`
    insert into sources (id, enabled, terms_status, base_url, terms_reviewed_at)
    values (${input.sourceId}, ${input.enabled}, ${input.termsStatus}, ${input.baseUrl}, now())
    on conflict (id) do update set
      enabled = excluded.enabled,
      terms_status = excluded.terms_status,
      base_url = excluded.base_url,
      terms_reviewed_at = now()
  `;
}

export async function upsertStore(sql: Sql, record: StoreRecord): Promise<string> {
  const [row] = await sql<{ id: string }[]>`
    insert into stores (
      source_id, external_id, name, description, city, province, cap, lat, lon, is_closed
    ) values (
      ${record.sourceId}, ${record.externalId}, ${record.name}, ${record.description},
      ${record.city}, ${record.province}, ${record.cap}, ${record.lat}, ${record.lon},
      ${record.isClosed}
    )
    on conflict (source_id, external_id) do update set
      name = excluded.name,
      description = excluded.description,
      city = excluded.city,
      province = excluded.province,
      cap = excluded.cap,
      lat = excluded.lat,
      lon = excluded.lon,
      is_closed = excluded.is_closed,
      updated_at = now()
    returning id
  `;
  if (!row) throw new Error("Failed to upsert store");
  return row.id;
}

export async function upsertPublication(
  sql: Sql,
  record: PublicationRecord,
): Promise<string> {
  const [row] = await sql<{ id: string }[]>`
    insert into publications (
      source_id, store_id, external_id, slug, title, source_url, valid_from, valid_to
    ) values (
      ${record.sourceId}, ${record.storeId}, ${record.externalId}, ${record.slug},
      ${record.title}, ${record.sourceUrl}, ${record.validFrom}, ${record.validTo}
    )
    on conflict (source_id, store_id, external_id) do update set
      slug = excluded.slug,
      title = excluded.title,
      source_url = excluded.source_url,
      valid_from = excluded.valid_from,
      valid_to = excluded.valid_to,
      updated_at = now()
    returning id
  `;
  if (!row) throw new Error("Failed to upsert publication");
  return row.id;
}

export async function startSourceCheck(sql: Sql, sourceId: string): Promise<string> {
  const [row] = await sql<{ id: string }[]>`
    insert into source_checks (source_id, status) values (${sourceId}, 'running') returning id
  `;
  if (!row) throw new Error("Failed to start source check");
  return row.id;
}

export async function finishSourceCheck(
  sql: Sql,
  checkId: string,
  status: "ok" | "partial" | "failed",
  counts: { publications: number; offers: number; rejected: number },
  errorSummary: string | null,
): Promise<void> {
  await sql`
    update source_checks set
      finished_at = now(), status = ${status},
      publications_seen = ${counts.publications}, offers_seen = ${counts.offers},
      rejected_count = ${counts.rejected}, error_summary = ${errorSummary}
    where id = ${checkId}
  `;
}

export async function recordPublicationRun(
  sql: Sql,
  input: {
    checkId: string;
    publicationId: string;
    status: "running" | "ok" | "partial" | "failed";
    pagesRead: number;
    itemCount: number;
    rejectedCount: number;
    errorSummary: string | null;
  },
): Promise<void> {
  await sql`
    insert into publication_runs (
      check_id, publication_id, status, pages_read, item_count, rejected_count, error_summary
    ) values (
      ${input.checkId}, ${input.publicationId}, ${input.status}, ${input.pagesRead},
      ${input.itemCount}, ${input.rejectedCount}, ${input.errorSummary}
    )
    on conflict (check_id, publication_id) do update set
      status = excluded.status,
      pages_read = excluded.pages_read,
      item_count = excluded.item_count,
      rejected_count = excluded.rejected_count,
      error_summary = excluded.error_summary
  `;
}

export async function recordOffer(sql: Sql, record: OfferRecord): Promise<"inserted" | "seen"> {
  return sql.begin(async (transaction) => {
    const [alias] = await transaction<{ id: string }[]>`
      insert into product_aliases (source_id, product_code, raw_title)
      select source_id, ${record.productCode}, ${record.rawTitle}
      from publications where id = ${record.publicationId}
      on conflict (source_id, product_code, raw_title) do update set raw_title = excluded.raw_title
      returning id
    `;
    if (!alias) throw new Error("Failed to resolve product alias");
    const [base] = await transaction<{ id: string; raw_title: string }[]>`
      select id, raw_title from offers
      where publication_id = ${record.publicationId} and offer_key = ${record.offerKey}
      for update
    `;
    const versionedOfferKey = base && base.raw_title !== record.rawTitle
      ? titleVariantOfferKey(record.offerKey, record.rawTitle)
      : record.offerKey;
    let existingId = base?.id ?? null;
    if (base && versionedOfferKey !== record.offerKey) {
      const [version] = await transaction<{ id: string }[]>`
        select id from offers
        where publication_id = ${record.publicationId} and offer_key = ${versionedOfferKey}
        for update
      `;
      existingId = version?.id ?? null;
    }
    if (existingId) {
      await transaction`update offers set last_seen = now() where id = ${existingId}`;
    } else {
      await transaction`
        insert into offers (
          publication_id, product_alias_id, source_offer_id, product_code, raw_title,
          base_price_cents, promo_price_cents, effective_total_price_cents,
          original_total_price_cents, effective_unit_price, unit_price_unit,
          quantity, quantity_unit, pack_count, total_base_quantity,
          mechanic_code, paid_quantity, received_quantity, is_organic, is_wholemeal,
          conditions, valid_from, valid_to, offer_key, title_base_offer_key
        ) values (
          ${record.publicationId}, ${alias.id}, ${record.sourceOfferId}, ${record.productCode}, ${record.rawTitle},
          ${record.basePriceCents}, ${record.promoPriceCents}, ${record.effectiveTotalPriceCents},
          ${record.originalTotalPriceCents}, ${record.effectiveUnitPrice}, ${record.unitPriceUnit},
          ${record.quantity}, ${record.quantityUnit}, ${record.packCount}, ${record.totalBaseQuantity},
          ${record.mechanicCode}, ${record.paidQuantity}, ${record.receivedQuantity},
          ${record.isOrganic}, ${record.isWholemeal}, ${transaction.json(record.conditions)},
          ${record.validFrom}, ${record.validTo}, ${versionedOfferKey},
          ${versionedOfferKey === record.offerKey ? null : record.offerKey}
        )
      `;
    }
    const [inserted] = await transaction<{ id: string }[]>`
      select id from offers
      where publication_id = ${record.publicationId} and offer_key = ${versionedOfferKey}
    `;
    if (!inserted) throw new Error("Failed to record offer");
    if (base) {
      await transaction`
        update offers set is_superseded = (id <> ${inserted.id})
        where publication_id = ${record.publicationId}
          and (offer_key = ${record.offerKey} or title_base_offer_key = ${record.offerKey})
      `;
    }
    await transaction`
      insert into offer_stores (offer_id, store_id) values (${inserted.id}, ${record.storeId})
      on conflict do nothing
    `;
    return existingId ? "seen" : "inserted";
  });
}
