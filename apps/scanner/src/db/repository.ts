import type { Sql, TransactionSql } from "postgres";
import type { SourceBootstrap, StoredSourceConfig } from "../config.js";
import type {
  StoredContentPage,
  StoredPublicationContent,
} from "../publication-content.js";
import { planOfferBatch, type ExistingOfferVersion } from "./offer-batch.js";

type QuerySql = Sql | TransactionSql;
const BATCH_SIZE = 500;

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

export interface PublicationRunRecord {
  checkId: string;
  publicationId: string;
  status: "running" | "ok" | "partial" | "failed";
  pagesRead: number;
  itemCount: number;
  rejectedCount: number;
  errorSummary: string | null;
}

export interface ChangedPublicationPersistence {
  publicationId: string;
  offers: OfferRecord[];
  run: PublicationRunRecord;
  content: Omit<StoredPublicationContent, "verifiedAt">;
}

function sqlChunks<T>(items: readonly T[], size: number = BATCH_SIZE): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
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

export async function listSourceConfigs(sql: Sql): Promise<StoredSourceConfig[]> {
  const rows = await sql<{
    id: string;
    base_url: string | null;
    enabled: boolean;
    terms_status: SourceBootstrap["termsStatus"];
    display_name: string | null;
    terms_reviewed_at: Date | null;
  }[]>`
    select id, base_url, enabled, terms_status, display_name, terms_reviewed_at
    from sources
    order by id
  `;
  return rows.map((row) => ({
    sourceId: row.id,
    baseUrl: row.base_url,
    enabled: row.enabled,
    termsStatus: row.terms_status,
    displayName: row.display_name,
    termsReviewedAt: row.terms_reviewed_at,
  }));
}

export async function configureSource(
  sql: Sql,
  input: {
    sourceId: string;
    baseUrl: string;
    termsStatus: SourceBootstrap["termsStatus"];
    enabled: boolean;
    displayName?: string | null;
  },
): Promise<void> {
  await sql`
    insert into sources (id, enabled, terms_status, base_url, terms_reviewed_at, display_name)
    values (
      ${input.sourceId}, ${input.enabled}, ${input.termsStatus}, ${input.baseUrl}, now(),
      ${input.displayName ?? null}
    )
    on conflict (id) do update set
      enabled = excluded.enabled,
      terms_status = excluded.terms_status,
      base_url = excluded.base_url,
      terms_reviewed_at = now(),
      display_name = coalesce(excluded.display_name, sources.display_name)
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

export async function readPublicationContent(
  sql: Sql,
  publicationId: string,
): Promise<StoredPublicationContent | null> {
  const [row] = await sql<{
    publication_id: string;
    parser_version: string;
    content_hash: string;
    item_found: number;
    accepted_count: number;
    rejected_count: number;
    ignored_count: number;
    page_count: number;
    verified_at: Date;
  }[]>`
    select publication_id, parser_version, content_hash, item_found, accepted_count,
      rejected_count, ignored_count, page_count, verified_at
    from publication_contents where publication_id = ${publicationId}
  `;
  if (!row) return null;
  const pages = await sql<{
    content_hash: string;
    etag: string | null;
    last_modified: string | null;
  }[]>`
    select content_hash, etag, last_modified
    from publication_content_pages
    where publication_id = ${publicationId}
    order by page_index
  `;
  return {
    publicationId: row.publication_id,
    parserVersion: row.parser_version,
    contentHash: row.content_hash,
    sourceItemCount: row.item_found,
    acceptedCount: row.accepted_count,
    rejectedCount: row.rejected_count,
    ignoredCount: row.ignored_count,
    pageCount: row.page_count,
    pages: pages.map((page): StoredContentPage => ({
      contentHash: page.content_hash,
      etag: page.etag,
      lastModified: page.last_modified,
    })),
    verifiedAt: row.verified_at,
  };
}

async function savePublicationContentInTransaction(
  transaction: QuerySql,
  input: Omit<StoredPublicationContent, "verifiedAt">,
): Promise<void> {
  await transaction`
    insert into publication_contents (
      publication_id, parser_version, content_hash, item_found, accepted_count,
      rejected_count, ignored_count, page_count
    ) values (
      ${input.publicationId}, ${input.parserVersion}, ${input.contentHash}, ${input.sourceItemCount},
      ${input.acceptedCount}, ${input.rejectedCount}, ${input.ignoredCount}, ${input.pageCount}
    )
    on conflict (publication_id) do update set
      parser_version = excluded.parser_version,
      content_hash = excluded.content_hash,
      item_found = excluded.item_found,
      accepted_count = excluded.accepted_count,
      rejected_count = excluded.rejected_count,
      ignored_count = excluded.ignored_count,
      page_count = excluded.page_count,
      verified_at = now(),
      updated_at = now()
  `;
  await transaction`
    delete from publication_content_pages where publication_id = ${input.publicationId}
  `;
  if (input.pages.length === 0) return;
  const pages = input.pages.map((page, pageIndex) => ({
    publication_id: input.publicationId,
    page_index: pageIndex,
    content_hash: page.contentHash,
    etag: page.etag,
    last_modified: page.lastModified,
  }));
  await transaction`
    insert into publication_content_pages (
      publication_id, page_index, content_hash, etag, last_modified
    )
    select publication_id, page_index, content_hash, etag, last_modified
    from jsonb_to_recordset(${transaction.json(pages)}) as page(
      publication_id uuid, page_index integer, content_hash text,
      etag text, last_modified text
    )
  `;
}

export async function savePublicationContent(
  sql: Sql,
  input: Omit<StoredPublicationContent, "verifiedAt">,
): Promise<void> {
  await sql.begin((transaction) => savePublicationContentInTransaction(transaction, input));
}

export async function markPublicationContentVerified(
  sql: Sql,
  publicationId: string,
): Promise<void> {
  await sql`
    update publication_contents set
      verified_at = now(), updated_at = now()
    where publication_id = ${publicationId}
  `;
}

/** Record a successful unchanged observation without rewriting offer facts. */
export async function touchPublicationOffers(
  sql: Sql,
  publicationId: string,
): Promise<void> {
  await sql`
    update offers set last_seen = now()
    where publication_id = ${publicationId} and not is_superseded
  `;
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
  sql: QuerySql,
  input: PublicationRunRecord,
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

function aliasKey(productCode: string, rawTitle: string): string {
  return JSON.stringify([productCode, rawTitle]);
}

function assertOffersBelongToPublication(
  publicationId: string,
  offers: readonly OfferRecord[],
): void {
  if (offers.some((offer) => offer.publicationId !== publicationId)) {
    throw new Error("All offers in a batch must belong to the target publication");
  }
}

async function recordOffersInTransaction(
  transaction: TransactionSql,
  publicationId: string,
  records: readonly OfferRecord[],
): Promise<{ inserted: number; seen: number }> {
  assertOffersBelongToPublication(publicationId, records);
  if (records.length === 0) return { inserted: 0, seen: 0 };

  const [publication] = await transaction<{ id: string; source_id: string }[]>`
    select id, source_id from publications
    where id = ${publicationId}
    for update
  `;
  if (!publication) throw new Error("Publication not found for offer persistence");

  const existingRows = await transaction<{
    id: string;
    offer_key: string;
    raw_title: string;
  }[]>`
    select id, offer_key, raw_title from offers
    where publication_id = ${publicationId}
    order by offer_key
    for update
  `;
  const existing: ExistingOfferVersion[] = existingRows.map((row) => ({
    id: row.id,
    offerKey: row.offer_key,
    rawTitle: row.raw_title,
  }));
  const plan = planOfferBatch(records, existing);
  const offerIdByKey = new Map(existing.map((offer) => [offer.offerKey, offer.id]));

  const aliasRows = new Map<string, {
    product_code: string;
    raw_title: string;
  }>();
  for (const record of records) {
    const key = aliasKey(record.productCode, record.rawTitle);
    if (!aliasRows.has(key)) {
      aliasRows.set(key, { product_code: record.productCode, raw_title: record.rawTitle });
    }
  }
  const sortedAliases = [...aliasRows.entries()]
    .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    .map(([, row]) => row);
  const aliasIdByKey = new Map<string, string>();
  for (const chunk of sqlChunks(sortedAliases)) {
    const rows = await transaction<{ id: string; product_code: string; raw_title: string }[]>`
      insert into product_aliases (source_id, product_code, raw_title)
      select ${publication.source_id}, product_code, raw_title
      from jsonb_to_recordset(${transaction.json(chunk)}) as alias(
        product_code text, raw_title text
      )
      on conflict (source_id, product_code, raw_title) do update set raw_title = excluded.raw_title
      returning id, product_code, raw_title
    `;
    for (const row of rows) {
      aliasIdByKey.set(aliasKey(row.product_code, row.raw_title), row.id);
    }
  }

  for (const chunk of sqlChunks(plan.inserts)) {
    const offerRows = chunk.map((planned) => {
      const record = planned.record;
      const aliasId = aliasIdByKey.get(aliasKey(record.productCode, record.rawTitle));
      if (!aliasId) throw new Error("Failed to resolve product alias");
      return {
        publication_id: publicationId,
        product_alias_id: aliasId,
        source_offer_id: record.sourceOfferId,
        product_code: record.productCode,
        raw_title: record.rawTitle,
        base_price_cents: record.basePriceCents,
        promo_price_cents: record.promoPriceCents,
        effective_total_price_cents: record.effectiveTotalPriceCents,
        original_total_price_cents: record.originalTotalPriceCents,
        effective_unit_price: record.effectiveUnitPrice,
        unit_price_unit: record.unitPriceUnit,
        quantity: record.quantity,
        quantity_unit: record.quantityUnit,
        pack_count: record.packCount,
        total_base_quantity: record.totalBaseQuantity,
        mechanic_code: record.mechanicCode,
        paid_quantity: record.paidQuantity,
        received_quantity: record.receivedQuantity,
        is_organic: record.isOrganic,
        is_wholemeal: record.isWholemeal,
        conditions: record.conditions,
        valid_from: record.validFrom,
        valid_to: record.validTo,
        offer_key: planned.effectiveOfferKey,
        title_base_offer_key: planned.titleBaseOfferKey,
      };
    });
    const rows = await transaction<{ id: string; offer_key: string }[]>`
      insert into offers (
        publication_id, product_alias_id, source_offer_id, product_code, raw_title,
        base_price_cents, promo_price_cents, effective_total_price_cents,
        original_total_price_cents, effective_unit_price, unit_price_unit,
        quantity, quantity_unit, pack_count, total_base_quantity,
        mechanic_code, paid_quantity, received_quantity, is_organic, is_wholemeal,
        conditions, valid_from, valid_to, offer_key, title_base_offer_key
      )
      select
        publication_id, product_alias_id, source_offer_id, product_code, raw_title,
        base_price_cents, promo_price_cents, effective_total_price_cents,
        original_total_price_cents, effective_unit_price, unit_price_unit,
        quantity, quantity_unit, pack_count, total_base_quantity,
        mechanic_code, paid_quantity, received_quantity, is_organic, is_wholemeal,
        conditions, valid_from, valid_to, offer_key, title_base_offer_key
      from jsonb_to_recordset(${transaction.json(offerRows)}) as offer(
        publication_id uuid, product_alias_id uuid, source_offer_id text, product_code text,
        raw_title text, base_price_cents integer, promo_price_cents integer,
        effective_total_price_cents integer, original_total_price_cents integer,
        effective_unit_price numeric, unit_price_unit text, quantity numeric,
        quantity_unit text, pack_count integer, total_base_quantity numeric,
        mechanic_code text, paid_quantity integer, received_quantity integer,
        is_organic boolean, is_wholemeal boolean, conditions jsonb, valid_from date,
        valid_to date, offer_key text, title_base_offer_key text
      )
      returning id, offer_key
    `;
    for (const row of rows) {
      if (offerIdByKey.has(row.offer_key)) {
        throw new Error("Offer batch inserted an offer key twice");
      }
      offerIdByKey.set(row.offer_key, row.id);
    }
  }

  for (const keyChunk of sqlChunks(plan.seenOfferKeys)) {
    await transaction`
      update offers set last_seen = now()
      where publication_id = ${publicationId}
        and offer_key in ${transaction(keyChunk)}
    `;
  }

  if (plan.activeFamilies.length > 0) {
    const familyRows = plan.activeFamilies.map((family) => ({
      base_offer_key: family.baseOfferKey,
      active_offer_key: family.activeOfferKey,
    }));
    for (const chunk of sqlChunks(familyRows)) {
      await transaction`
        update offers as offer
        set is_superseded = (offer.offer_key <> active.active_offer_key)
        from jsonb_to_recordset(${transaction.json(chunk)}) as active(
          base_offer_key text, active_offer_key text
        )
        where offer.publication_id = ${publicationId}
          and (
            offer.offer_key = active.base_offer_key
            or offer.title_base_offer_key = active.base_offer_key
          )
      `;
    }
  }

  const scopeRows = new Map<string, { offer_id: string; store_id: string }>();
  for (const selection of plan.scopeSelections) {
    const offerId = offerIdByKey.get(selection.offerKey);
    if (!offerId) throw new Error("Failed to resolve persisted offer for store scope");
    const key = JSON.stringify([offerId, selection.storeId]);
    if (!scopeRows.has(key)) {
      scopeRows.set(key, { offer_id: offerId, store_id: selection.storeId });
    }
  }
  for (const chunk of sqlChunks([...scopeRows.values()])) {
    await transaction`
      insert into offer_stores (offer_id, store_id)
      select offer_id, store_id
      from jsonb_to_recordset(${transaction.json(chunk)}) as scope(
        offer_id uuid, store_id uuid
      )
      on conflict do nothing
    `;
  }

  let inserted = 0;
  for (const outcome of plan.outcomes) {
    if (outcome === "inserted") inserted += 1;
  }
  return { inserted, seen: plan.outcomes.length - inserted };
}

export async function recordOffers(
  sql: Sql,
  records: readonly OfferRecord[],
): Promise<{ inserted: number; seen: number }> {
  if (records.length === 0) return { inserted: 0, seen: 0 };
  const publicationId = records[0]!.publicationId;
  assertOffersBelongToPublication(publicationId, records);
  return sql.begin((transaction) =>
    recordOffersInTransaction(transaction, publicationId, records),
  );
}

export async function recordOffer(sql: Sql, record: OfferRecord): Promise<"inserted" | "seen"> {
  const result = await recordOffers(sql, [record]);
  return result.inserted === 1 ? "inserted" : "seen";
}

export async function persistChangedPublication(
  sql: Sql,
  input: ChangedPublicationPersistence,
): Promise<{ inserted: number; seen: number }> {
  assertOffersBelongToPublication(input.publicationId, input.offers);
  if (input.run.publicationId !== input.publicationId || input.content.publicationId !== input.publicationId) {
    throw new Error("Publication run, content, and offers must target the same publication");
  }
  return sql.begin(async (transaction) => {
    const persisted = await recordOffersInTransaction(
      transaction,
      input.publicationId,
      input.offers,
    );
    await recordPublicationRun(transaction, input.run);
    await savePublicationContentInTransaction(transaction, input.content);
    return persisted;
  });
}
