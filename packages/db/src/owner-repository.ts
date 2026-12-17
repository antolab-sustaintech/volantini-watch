import type { Sql, TransactionSql } from "postgres";
import { equivalentOfferGroupKey } from "./offer-grouping.js";

type QuerySql = Sql | TransactionSql;

async function withTransaction<T>(
  sql: QuerySql,
  work: (transaction: TransactionSql) => Promise<T>,
): Promise<T> {
  const root = sql as Sql;
  if (typeof root.begin === "function") return root.begin(work);
  return work(sql as TransactionSql);
}
import {
  canonicalProductIdentity,
  normalizeProductText,
  romeCalendarDate,
  type ProductFacets,
  type UnitPriceUnit,
} from "@volantini-watch/shared";

export interface ProfileRecord {
  id: string;
  telegramUserId: string;
  telegramChatId: string;
  cap: string | null;
  radiusKm: number;
}

export type WatchBasis = "exact" | "brand" | "generic";
export type WatchStatus = "active" | "paused" | "closed";
export type WatchRecurrence = "recurring" | "one_time";
export type TargetBehavior = "hard" | "highlight";
export type WatchChannel = "in_store" | "online" | "both";
export type LocationMode = "default" | "custom" | "anywhere";
export type DiscoveryPolicy = "strict" | "curated" | "open";

export interface WatchOptions {
  recurrence: WatchRecurrence;
  targetUnitPrice: number | null;
  targetBehavior: TargetBehavior | null;
  channel: WatchChannel;
  locationMode: LocationMode;
  customRadiusKm: number | null;
  discoveryPolicy: DiscoveryPolicy;
}

export interface WatchRecord extends WatchOptions {
  id: string;
  userId: string;
  matchBasis: WatchBasis;
  productId: string | null;
  category: string;
  categoryKey: string;
  brand: string | null;
  brandKey: string | null;
  productLine: string | null;
  variant: string | null;
  facets: ProductFacets;
  comparisonUnit: UnitPriceUnit;
  status: WatchStatus;
}

export const defaultWatchOptions: WatchOptions = {
  recurrence: "recurring",
  targetUnitPrice: null,
  targetBehavior: null,
  channel: "in_store",
  locationMode: "default",
  customRadiusKm: null,
  discoveryPolicy: "curated",
};

interface ProfileRow {
  id: string;
  telegram_user_id: string;
  telegram_chat_id: string;
  cap: string | null;
  radius_km: string;
}

interface WatchRow {
  id: string;
  user_id: string;
  match_basis: WatchBasis;
  product_id: string | null;
  category: string | null;
  category_key: string | null;
  brand: string | null;
  brand_key: string | null;
  canonical_product_line: string | null;
  variant: string | null;
  facets: ProductFacets;
  comparison_unit: UnitPriceUnit;
  recurrence: WatchRecurrence;
  target_unit_price: string | null;
  target_behavior: TargetBehavior | null;
  channel: WatchChannel;
  location_mode: LocationMode;
  custom_radius_km: string | null;
  discovery_policy: DiscoveryPolicy;
  status: WatchStatus;
  product_category: string | null;
  product_category_key: string | null;
  product_brand: string | null;
  product_brand_key: string | null;
  product_line: string | null;
  product_variant: string | null;
}

function mapProfile(row: ProfileRow): ProfileRecord {
  return {
    id: row.id,
    telegramUserId: row.telegram_user_id,
    telegramChatId: row.telegram_chat_id,
    cap: row.cap,
    radiusKm: Number(row.radius_km),
  };
}

function mapWatch(row: WatchRow): WatchRecord {
  const category = row.product_category ?? row.category;
  const categoryKey = row.product_category_key ?? row.category_key;
  if (!category || !categoryKey) throw new Error("Watch category is missing");
  return {
    id: row.id,
    userId: row.user_id,
    matchBasis: row.match_basis,
    productId: row.product_id,
    category,
    categoryKey,
    brand: row.product_brand ?? row.brand,
    brandKey: row.product_brand_key ?? row.brand_key,
    productLine: row.canonical_product_line,
    variant: row.product_variant,
    facets: row.facets,
    comparisonUnit: row.comparison_unit,
    recurrence: row.recurrence,
    targetUnitPrice: row.target_unit_price === null ? null : Number(row.target_unit_price),
    targetBehavior: row.target_behavior,
    channel: row.channel,
    locationMode: row.location_mode,
    customRadiusKm: row.custom_radius_km === null ? null : Number(row.custom_radius_km),
    discoveryPolicy: row.discovery_policy,
    status: row.status,
  };
}

async function selectWatch(sql: QuerySql, userId: string, watchId: string): Promise<WatchRecord | null> {
  const [row] = await sql<WatchRow[]>`
    select w.*, p.category as product_category, p.category_key as product_category_key,
      p.brand as product_brand, p.brand_key as product_brand_key,
      p.product_line as canonical_product_line, p.variant as product_variant
    from watch_items w
    left join products p on p.id = w.product_id
    where w.user_id = ${userId} and w.id = ${watchId}
  `;
  return row ? mapWatch(row) : null;
}

export async function startOwner(
  sql: QuerySql,
  input: { telegramUserId: string; telegramChatId: string; ownerTelegramId: string },
): Promise<ProfileRecord | null> {
  if (input.telegramUserId !== input.ownerTelegramId) return null;
  const [row] = await sql<ProfileRow[]>`
    insert into profiles (telegram_user_id, telegram_chat_id)
    values (${input.telegramUserId}, ${input.telegramChatId})
    on conflict (telegram_user_id) do update set
      telegram_chat_id = excluded.telegram_chat_id,
      updated_at = now()
    returning *
  `;
  return row ? mapProfile(row) : null;
}

/** Identity-resolution entry point; all subsequent private helpers require the internal user id. */
export async function profileByTelegramId(
  sql: QuerySql,
  telegramUserId: string,
): Promise<ProfileRecord | null> {
  const [row] = await sql<ProfileRow[]>`
    select * from profiles where telegram_user_id = ${telegramUserId}
  `;
  return row ? mapProfile(row) : null;
}

export async function getProfile(sql: QuerySql, userId: string): Promise<ProfileRecord | null> {
  const [row] = await sql<ProfileRow[]>`select * from profiles where id = ${userId}`;
  return row ? mapProfile(row) : null;
}

export async function setProfileCap(
  sql: QuerySql,
  userId: string,
  cap: string,
): Promise<ProfileRecord | null> {
  const [row] = await sql<ProfileRow[]>`
    update profiles set cap = ${cap}, updated_at = now()
    where id = ${userId} and exists (select 1 from cap_centroids where cap_centroids.cap = ${cap})
    returning *
  `;
  return row ? mapProfile(row) : null;
}

export async function setProfileRadius(
  sql: QuerySql,
  userId: string,
  radiusKm: number,
): Promise<ProfileRecord | null> {
  const [row] = await sql<ProfileRow[]>`
    update profiles set radius_km = ${radiusKm}, updated_at = now()
    where id = ${userId}
    returning *
  `;
  return row ? mapProfile(row) : null;
}

export async function listSources(sql: QuerySql): Promise<{ id: string; enabled: boolean }[]> {
  return sql<{ id: string; enabled: boolean }[]>`
    select id, enabled from sources order by id
  `;
}

export async function setChainExclusion(
  sql: QuerySql,
  userId: string,
  sourceId: string,
  excluded: boolean,
  watchId: string | null = null,
): Promise<void> {
  if (watchId !== null) {
    const watch = await selectWatch(sql, userId, watchId);
    if (!watch) throw new Error("Watch not found");
  }
  if (excluded) {
    await sql`
      insert into chain_exclusions (user_id, watch_id, source_id)
      values (${userId}, ${watchId}, ${sourceId})
      on conflict do nothing
    `;
  } else if (watchId === null) {
    await sql`
      delete from chain_exclusions
      where user_id = ${userId} and watch_id is null and source_id = ${sourceId}
    `;
  } else {
    await sql`
      delete from chain_exclusions
      where user_id = ${userId} and watch_id = ${watchId} and source_id = ${sourceId}
    `;
  }
}

export async function listChainExclusions(
  sql: QuerySql,
  userId: string,
  watchId: string | null = null,
): Promise<string[]> {
  const rows = watchId === null
    ? await sql<{ source_id: string }[]>`
        select source_id from chain_exclusions
        where user_id = ${userId} and watch_id is null order by source_id
      `
    : await sql<{ source_id: string }[]>`
        select source_id from chain_exclusions
        where user_id = ${userId} and watch_id = ${watchId} order by source_id
      `;
  return rows.map((row) => row.source_id);
}

function normalizedFacets(facets: ProductFacets): ProductFacets {
  return Object.fromEntries(
    Object.entries(facets).map(([key, value]) => [normalizeProductText(key), value]),
  );
}

function optionValues(options: WatchOptions) {
  if ((options.targetUnitPrice === null) !== (options.targetBehavior === null)) {
    throw new Error("Target price and behavior must be provided together");
  }
  if ((options.locationMode === "custom") !== (options.customRadiusKm !== null)) {
    throw new Error("Custom location mode requires exactly one custom radius");
  }
  return options;
}

export async function createExactWatch(
  sql: QuerySql,
  userId: string,
  input: {
    category: string;
    brand: string;
    productLine: string;
    variant: string;
    facets: ProductFacets;
    comparisonUnit: UnitPriceUnit;
    options?: WatchOptions;
  },
): Promise<WatchRecord> {
  const options = optionValues(input.options ?? defaultWatchOptions);
  const facets = normalizedFacets(input.facets);
  const identity = {
    category: input.category,
    brand: input.brand,
    productLine: input.productLine,
    variant: input.variant,
    facets,
    comparisonUnit: input.comparisonUnit,
  };
  const identityKey = canonicalProductIdentity(identity);
  return withTransaction(sql, async (transaction) => {
    const [product] = await transaction<{ id: string }[]>`
      insert into products (
        category, category_key, brand, brand_key, product_line, product_line_key,
        variant, variant_key, facets, comparison_unit, identity_key
      ) values (
        ${input.category}, ${normalizeProductText(input.category)},
        ${input.brand}, ${normalizeProductText(input.brand)},
        ${input.productLine}, ${normalizeProductText(input.productLine)},
        ${input.variant}, ${normalizeProductText(input.variant)},
        ${transaction.json(facets)}, ${input.comparisonUnit}, ${identityKey}
      )
      on conflict (identity_key) do update set updated_at = products.updated_at
      returning id
    `;
    if (!product) throw new Error("Failed to resolve canonical product");
    const [watch] = await transaction<{ id: string }[]>`
      insert into watch_items (
        user_id, match_basis, product_id, facets, comparison_unit,
        recurrence, target_unit_price, target_behavior, channel,
        location_mode, custom_radius_km, discovery_policy
      ) values (
        ${userId}, 'exact', ${product.id}, ${transaction.json(facets)}, ${input.comparisonUnit},
        ${options.recurrence}, ${options.targetUnitPrice}, ${options.targetBehavior}, ${options.channel},
        ${options.locationMode}, ${options.customRadiusKm}, ${options.discoveryPolicy}
      ) returning id
    `;
    if (!watch) throw new Error("Failed to create watch");
    const result = await selectWatch(transaction, userId, watch.id);
    if (!result) throw new Error("Failed to load created watch");
    return result;
  });
}

export async function createCriteriaWatch(
  sql: QuerySql,
  userId: string,
  input: {
    matchBasis: "brand" | "generic";
    category: string;
    brand: string | null;
    facets: ProductFacets;
    comparisonUnit: UnitPriceUnit;
    options?: WatchOptions;
  },
): Promise<WatchRecord> {
  if (input.matchBasis === "brand" && input.brand === null) {
    throw new Error("Brand watches require a brand");
  }
  if (input.matchBasis === "generic" && input.brand !== null) {
    throw new Error("Generic watches cannot have a mandatory brand");
  }
  const options = optionValues(
    input.options ?? {
      ...defaultWatchOptions,
      discoveryPolicy: input.matchBasis === "generic" ? "open" : "curated",
    },
  );
  const facets = normalizedFacets(input.facets);
  const [watch] = await sql<{ id: string }[]>`
    insert into watch_items (
      user_id, match_basis, category, category_key, brand, brand_key, facets, comparison_unit,
      recurrence, target_unit_price, target_behavior, channel,
      location_mode, custom_radius_km, discovery_policy
    ) values (
      ${userId}, ${input.matchBasis}, ${input.category}, ${normalizeProductText(input.category)},
      ${input.brand}, ${input.brand === null ? null : normalizeProductText(input.brand)},
      ${sql.json(facets)}, ${input.comparisonUnit},
      ${options.recurrence}, ${options.targetUnitPrice}, ${options.targetBehavior}, ${options.channel},
      ${options.locationMode}, ${options.customRadiusKm}, ${options.discoveryPolicy}
    ) returning id
  `;
  if (!watch) throw new Error("Failed to create watch");
  const result = await selectWatch(sql, userId, watch.id);
  if (!result) throw new Error("Failed to load created watch");
  return result;
}

export async function listWatches(sql: QuerySql, userId: string): Promise<WatchRecord[]> {
  const rows = await sql<WatchRow[]>`
    select w.*, p.category as product_category, p.category_key as product_category_key,
      p.brand as product_brand, p.brand_key as product_brand_key,
      p.product_line as canonical_product_line, p.variant as product_variant
    from watch_items w
    left join products p on p.id = w.product_id
    where w.user_id = ${userId}
    order by w.created_at, w.id
  `;
  return rows.map(mapWatch);
}

export async function getWatch(sql: QuerySql, userId: string, watchId: string): Promise<WatchRecord | null> {
  return selectWatch(sql, userId, watchId);
}

export async function updateWatchOptions(
  sql: QuerySql,
  userId: string,
  watchId: string,
  options: WatchOptions,
): Promise<WatchRecord | null> {
  optionValues(options);
  await sql`
    update watch_items set
      recurrence = ${options.recurrence}, target_unit_price = ${options.targetUnitPrice},
      target_behavior = ${options.targetBehavior}, channel = ${options.channel},
      location_mode = ${options.locationMode}, custom_radius_km = ${options.customRadiusKm},
      discovery_policy = ${options.discoveryPolicy}, updated_at = now()
    where id = ${watchId} and user_id = ${userId}
  `;
  return selectWatch(sql, userId, watchId);
}

export async function setWatchStatus(
  sql: QuerySql,
  userId: string,
  watchId: string,
  status: "active" | "paused",
): Promise<WatchRecord | null> {
  const previousStatus = status === "active" ? "paused" : "active";
  const updated = await sql<{ id: string }[]>`
    update watch_items set status = ${status}, updated_at = now()
    where id = ${watchId} and user_id = ${userId} and status = ${previousStatus}
    returning id
  `;
  if (updated.length === 0) return null;
  return selectWatch(sql, userId, watchId);
}

export async function deleteWatch(sql: QuerySql, userId: string, watchId: string): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`
    delete from watch_items where id = ${watchId} and user_id = ${userId} returning id
  `;
  return rows.length > 0;
}

export async function requestProfileDeletion(sql: QuerySql, userId: string): Promise<string | null> {
  const [row] = await sql<{ deletion_token: string }[]>`
    update profiles set deletion_token = gen_random_uuid(), deletion_requested_at = now(), updated_at = now()
    where id = ${userId}
    returning deletion_token
  `;
  return row?.deletion_token ?? null;
}

export async function confirmProfileDeletion(
  sql: QuerySql,
  userId: string,
  token: string,
): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`
    delete from profiles
    where id = ${userId} and deletion_token = ${token}
      and deletion_requested_at > now() - interval '15 minutes'
    returning id
  `;
  return rows.length > 0;
}

export async function cancelProfileDeletion(
  sql: QuerySql,
  userId: string,
  token: string,
): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`
    update profiles set deletion_token = null, deletion_requested_at = null, updated_at = now()
    where id = ${userId} and deletion_token = ${token}
    returning id
  `;
  return rows.length > 0;
}

export async function deleteProfile(sql: QuerySql, userId: string): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`
    delete from profiles where id = ${userId} returning id
  `;
  return rows.length > 0;
}

export interface MatchCallbackRecord {
  id: string;
  watchId: string;
  outcome: "direct" | "needs_verification" | "alternative";
  promotedFromAlternative: boolean;
  aliasId: string;
  productId: string | null;
  brandKey: string | null;
}

export async function matchForCallback(
  sql: QuerySql,
  userId: string,
  matchId: string,
): Promise<MatchCallbackRecord | null> {
  const [row] = await sql<{
    id: string;
    watch_id: string;
    outcome: "direct" | "needs_verification" | "alternative";
    promoted_from_alternative: boolean;
    alias_id: string;
    product_id: string | null;
    brand_key: string | null;
  }[]>`
    select m.id, m.watch_id, m.outcome, m.promoted_from_alternative,
      pa.id as alias_id, pa.product_id, p.brand_key
    from watch_matches m
    join watch_items w on w.id = m.watch_id and w.user_id = m.user_id
    join offers o on o.id = m.offer_id
    join product_aliases pa on pa.id = o.product_alias_id
    left join products p on p.id = pa.product_id
    where m.id = ${matchId} and m.user_id = ${userId} and m.is_current
      and w.status = 'active'
      and (o.valid_from is null or o.valid_from <= (now() at time zone 'Europe/Rome')::date)
      and (o.valid_to is null or o.valid_to >= (now() at time zone 'Europe/Rome')::date)
  `;
  return row
    ? {
        id: row.id,
        watchId: row.watch_id,
        outcome: row.outcome,
        promotedFromAlternative: row.promoted_from_alternative,
        aliasId: row.alias_id,
        productId: row.product_id,
        brandKey: row.brand_key,
      }
    : null;
}

export interface IdentityCandidateRecord {
  matchId: string;
  watchId: string;
  category: string;
  brand: string | null;
  productLine: string | null;
  variant: string | null;
  rawTitle: string;
  effectiveTotalPriceCents: number | null;
  promoPriceCents: number | null;
  basePriceCents: number;
  validFrom: string | null;
  validTo: string | null;
  sourceUrl: string;
}

export interface IdentityCandidateList {
  total: number;
  items: IdentityCandidateRecord[];
}

/** Current unresolved exact-watch candidates owned by one profile. */
export async function listIdentityCandidates(
  sql: QuerySql,
  userId: string,
  asOf: string = romeCalendarDate(),
  limit = 10,
): Promise<IdentityCandidateList> {
  const boundedLimit = Math.min(Math.max(Math.trunc(limit), 1), 20);
  const rows = await sql<{
    match_id: string;
    watch_id: string;
    category: string;
    brand: string | null;
    product_line: string | null;
    variant: string | null;
    raw_title: string;
    effective_total_price_cents: number | null;
    promo_price_cents: number | null;
    base_price_cents: number;
    valid_from: string | null;
    valid_to: string | null;
    source_url: string;
    total: number;
  }[]>`
    select m.id as match_id, m.watch_id, p.category, p.brand, p.product_line, p.variant,
      o.raw_title, o.effective_total_price_cents, o.promo_price_cents, o.base_price_cents,
      o.valid_from::text as valid_from, o.valid_to::text as valid_to, publication.source_url,
      count(*) over()::int as total
    from watch_matches m
    join watch_items w on w.id = m.watch_id and w.user_id = m.user_id
    join products p on p.id = w.product_id
    join offers o on o.id = m.offer_id
    join publications publication on publication.id = o.publication_id
    where m.user_id = ${userId}
      and w.match_basis = 'exact'
      and w.status = 'active'
      and m.outcome = 'needs_verification'
      and m.is_current
      and (o.valid_from is null or o.valid_from <= ${asOf}::date)
      and (o.valid_to is null or o.valid_to >= ${asOf}::date)
    order by o.valid_to nulls last, m.last_matched_at desc, m.id
    limit ${boundedLimit}
  `;
  return {
    total: rows[0]?.total ?? 0,
    items: rows.map((row) => ({
      matchId: row.match_id,
      watchId: row.watch_id,
      category: row.category,
      brand: row.brand,
      productLine: row.product_line,
      variant: row.variant,
      rawTitle: row.raw_title,
      effectiveTotalPriceCents: row.effective_total_price_cents,
      promoPriceCents: row.promo_price_cents,
      basePriceCents: row.base_price_cents,
      validFrom: row.valid_from,
      validTo: row.valid_to,
      sourceUrl: row.source_url,
    })),
  };
}

export async function decideIdentity(
  sql: QuerySql,
  userId: string,
  watchId: string,
  aliasId: string,
  decision: "confirmed" | "rejected",
): Promise<void> {
  await withTransaction(sql, async (transaction) => {
    const watch = await selectWatch(transaction, userId, watchId);
    if (!watch || watch.matchBasis !== "exact" || !watch.productId) {
      throw new Error("Identity decisions require an exact watch");
    }
    const [alias] = await transaction<{ id: string; product_id: string | null }[]>`
      select id, product_id from product_aliases where id = ${aliasId} for update
    `;
    if (!alias) throw new Error("Alias not found");
    if (decision === "confirmed") {
      if (alias.product_id !== null && alias.product_id !== watch.productId) {
        throw new Error("Alias is already confirmed for another product");
      }
      await transaction`
        update product_aliases set product_id = ${watch.productId}, confirmed_at = now()
        where id = ${aliasId}
      `;
    }
    await transaction`
      insert into watch_identity_decisions (user_id, watch_id, alias_id, decision)
      values (${userId}, ${watchId}, ${aliasId}, ${decision})
      on conflict (watch_id, alias_id) do update set decision = excluded.decision, updated_at = now()
    `;
    if (decision === "confirmed") {
      await transaction`
        update watch_matches set outcome = 'direct', evidence_code = 'owner_confirmed_identity', last_matched_at = now()
        where user_id = ${userId} and watch_id = ${watchId}
          and offer_id in (select id from offers where product_alias_id = ${aliasId})
      `;
    } else {
      await transaction`
        delete from watch_matches
        where user_id = ${userId} and watch_id = ${watchId}
          and outcome = 'needs_verification'
          and offer_id in (select id from offers where product_alias_id = ${aliasId})
      `;
    }
  });
}

export async function setWatchPreference(
  sql: QuerySql,
  userId: string,
  watchId: string,
  target: { productId: string; brandKey?: never } | { brandKey: string; productId?: never },
  decision: "keep" | "reject",
): Promise<void> {
  const watch = await selectWatch(sql, userId, watchId);
  if (!watch) throw new Error("Watch not found");
  if ("productId" in target && target.productId !== undefined) {
    await sql`
      insert into watch_preferences (user_id, watch_id, product_id, decision)
      values (${userId}, ${watchId}, ${target.productId}, ${decision})
      on conflict (watch_id, product_id) where product_id is not null
      do update set decision = excluded.decision, updated_at = now()
    `;
    if (decision === "keep") {
      await sql`
        update watch_matches m set outcome = 'direct', evidence_code = 'personal_keep', promoted_from_alternative = true, last_matched_at = now()
        from offers o, product_aliases pa
        where m.user_id = ${userId} and m.watch_id = ${watchId} and m.outcome = 'alternative'
          and o.id = m.offer_id and pa.id = o.product_alias_id and pa.product_id = ${target.productId}
      `;
    } else {
      await sql`
        delete from watch_matches m using offers o, product_aliases pa
        where m.user_id = ${userId} and m.watch_id = ${watchId}
          and o.id = m.offer_id and pa.id = o.product_alias_id and pa.product_id = ${target.productId}
      `;
    }
  } else {
    await sql`
      insert into watch_preferences (user_id, watch_id, brand_key, decision)
      values (${userId}, ${watchId}, ${target.brandKey}, ${decision})
      on conflict (watch_id, brand_key) where brand_key is not null
      do update set decision = excluded.decision, updated_at = now()
    `;
    if (decision === "keep") {
      await sql`
        update watch_matches m set outcome = 'direct', evidence_code = 'personal_keep', promoted_from_alternative = true, last_matched_at = now()
        from offers o, product_aliases pa, products p
        where m.user_id = ${userId} and m.watch_id = ${watchId} and m.outcome = 'alternative'
          and o.id = m.offer_id and pa.id = o.product_alias_id and pa.product_id = p.id
          and p.brand_key = ${target.brandKey}
      `;
    } else {
      await sql`
        delete from watch_matches m using offers o, product_aliases pa, products p
        where m.user_id = ${userId} and m.watch_id = ${watchId}
          and o.id = m.offer_id and pa.id = o.product_alias_id and pa.product_id = p.id
          and p.brand_key = ${target.brandKey}
      `;
    }
  }
}

export async function markWatchPurchased(
  sql: QuerySql,
  userId: string,
  watchId: string,
): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`
    update watch_items set status = 'closed', updated_at = now()
    where id = ${watchId} and user_id = ${userId} and recurrence = 'one_time' and status = 'active'
    returning id
  `;
  return rows.length > 0;
}

export interface WatchOfferRecord {
  matchId: string;
  rawTitle: string;
  outcome: "direct" | "needs_verification" | "alternative";
  effectiveUnitPrice: number | null;
  unitPriceUnit: UnitPriceUnit | null;
  totalPriceCents: number;
  conditions: string[];
  supermarketName: string;
}

export async function listOffersForWatch(
  sql: QuerySql,
  userId: string,
  watchId: string,
): Promise<WatchOfferRecord[]> {
  const rows = await sql<{
    match_id: string;
    raw_title: string;
    supermarket_name: string;
    source_id: string;
    alias_id: string;
    product_id: string | null;
    outcome: "direct" | "needs_verification" | "alternative";
    promoted_from_alternative: boolean;
    target_met: boolean | null;
    channel: "in_store" | "online";
    effective_unit_price: string | null;
    unit_price_unit: UnitPriceUnit | null;
    effective_total_price_cents: number | null;
    promo_price_cents: number | null;
    base_price_cents: number;
    mechanic_code: string | null;
    paid_quantity: number | null;
    received_quantity: number | null;
    total_base_quantity: string | null;
    quantity_unit: string | null;
    valid_from: string | null;
    valid_to: string | null;
    conditions: string[];
  }[]>`
    select m.id as match_id, o.raw_title,
      coalesce(supermarket.display_name, supermarket.id) as supermarket_name,
      supermarket.id as source_id, o.product_alias_id as alias_id, pa.product_id,
      m.outcome, m.promoted_from_alternative, m.target_met, o.channel,
      o.effective_unit_price, o.unit_price_unit, o.effective_total_price_cents,
      o.promo_price_cents, o.base_price_cents, o.mechanic_code,
      o.paid_quantity, o.received_quantity, o.total_base_quantity, o.quantity_unit,
      o.valid_from::text as valid_from, o.valid_to::text as valid_to, o.conditions
    from watch_matches m
    join offers o on o.id = m.offer_id
    join publications p on p.id = o.publication_id
    join product_aliases pa on pa.id = o.product_alias_id
    join sources supermarket on supermarket.id = p.source_id
    where m.user_id = ${userId} and m.watch_id = ${watchId} and m.is_current
    order by m.outcome, o.effective_unit_price nulls last, o.raw_title, m.id
  `;
  const groups = new Map<string, typeof rows[number]>();
  for (const row of rows) {
    const key = equivalentOfferGroupKey({
      sourceId: row.source_id,
      aliasId: row.alias_id,
      outcome: row.outcome,
      productId: row.product_id,
      promotedFromAlternative: row.promoted_from_alternative,
      targetMet: row.target_met,
      channel: row.channel,
      basePriceCents: row.base_price_cents,
      promoPriceCents: row.promo_price_cents,
      effectiveTotalPriceCents: row.effective_total_price_cents,
      unitPriceValue: row.effective_unit_price === null ? null : Number(row.effective_unit_price),
      unitPriceUnit: row.unit_price_unit,
      mechanicCode: row.mechanic_code,
      paidQuantity: row.paid_quantity,
      receivedQuantity: row.received_quantity,
      totalBaseQuantity: row.total_base_quantity === null ? null : Number(row.total_base_quantity),
      quantityUnit: row.quantity_unit,
      validFrom: row.valid_from,
      validTo: row.valid_to,
      conditions: row.conditions,
    });
    if (!groups.has(key)) groups.set(key, row);
  }
  return [...groups.values()].slice(0, 50).map((row) => ({
    matchId: row.match_id,
    rawTitle: row.raw_title,
    outcome: row.outcome,
    effectiveUnitPrice: row.effective_unit_price === null ? null : Number(row.effective_unit_price),
    unitPriceUnit: row.unit_price_unit,
    totalPriceCents: row.effective_total_price_cents ?? row.promo_price_cents ?? row.base_price_cents,
    conditions: row.conditions,
    supermarketName: row.supermarket_name,
  }));
}
