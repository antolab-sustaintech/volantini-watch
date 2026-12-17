import type { Sql, TransactionSql } from "postgres";
import {
  aggregateGenericMatches,
  eligibleStoreIntersection,
  getEligibleStoreIds,
  matchWatchOffers,
  normalizeMatchText,
  type MatchResult,
  type MatchingProfile,
  type Offer,
  type OnlineOfferScope,
  type ProductAlias,
  type Store,
  type StructuredProduct,
  type WatchIdentityDecision,
  type WatchItem,
  type WatchPreference,
} from "@volantini-watch/shared";
import { equivalentOfferGroupKey } from "./offer-grouping.js";
import { getProfile, listWatches, type WatchRecord } from "./owner-repository.js";

type QuerySql = Sql | TransactionSql;

interface OfferContext extends Offer {
  sourceId: string;
  firstSeen: Date;
  basePriceCents: number;
  promoPriceCents: number | null;
  effectiveTotalPriceCents: number | null;
  mechanicCode: string | null;
  paidQuantity: number | null;
  receivedQuantity: number | null;
  totalBaseQuantity: number | null;
  quantityUnit: string | null;
  conditions: string[];
}

interface PublicMatchingData {
  products: StructuredProduct[];
  aliases: ProductAlias[];
  offers: OfferContext[];
  stores: Store[];
}

async function loadPublicMatchingData(sql: QuerySql, asOf: string): Promise<PublicMatchingData> {
  const [productRows, aliasRows, offerRows, storeRows, offerStoreRows, deliveryRows] = await Promise.all([
    sql<{
      id: string;
      category: string;
      brand: string | null;
      product_line: string | null;
      variant: string | null;
      facets: StructuredProduct["facets"];
      comparison_unit: string | null;
    }[]>`select id, category, brand, product_line, variant, facets, comparison_unit from products`,
    sql<{ id: string; product_id: string | null; raw_title: string }[]>`
      select id, product_id, raw_title from product_aliases
    `,
    sql<{
      id: string;
      product_alias_id: string;
      effective_unit_price: string | null;
      unit_price_unit: string | null;
      channel: "in_store" | "online";
      valid_from: string | null;
      valid_to: string | null;
      source_id: string;
      first_seen: Date;
      base_price_cents: number;
      promo_price_cents: number | null;
      effective_total_price_cents: number | null;
      mechanic_code: string | null;
      paid_quantity: number | null;
      received_quantity: number | null;
      total_base_quantity: string | null;
      quantity_unit: string | null;
      conditions: string[];
    }[]>`
      select o.id, o.product_alias_id, o.effective_unit_price, o.unit_price_unit,
        o.channel, o.valid_from::text as valid_from, o.valid_to::text as valid_to, p.source_id, o.first_seen,
        o.base_price_cents, o.promo_price_cents, o.effective_total_price_cents,
        o.mechanic_code, o.paid_quantity, o.received_quantity, o.total_base_quantity, o.quantity_unit, o.conditions
      from offers o join publications p on p.id = o.publication_id
      where (o.valid_from is null or o.valid_from <= ${asOf})
        and (o.valid_to is null or o.valid_to >= ${asOf})
        and not o.is_superseded
    `,
    sql<{ id: string; lat: number; lon: number; is_closed: boolean }[]>`
      select id, lat, lon, is_closed from stores
    `,
    sql<{ offer_id: string; store_id: string; channel: "in_store" | "online" }[]>`
      select os.offer_id, os.store_id, o.channel from offer_stores os join offers o on o.id = os.offer_id
      where (o.valid_from is null or o.valid_from <= ${asOf})
        and (o.valid_to is null or o.valid_to >= ${asOf})
        and not o.is_superseded
    `,
    sql<{ offer_id: string; scope_type: "national" | "cap"; cap: string | null }[]>`
      select ds.offer_id, ds.scope_type, ds.cap from offer_delivery_scopes ds
      join offers o on o.id = ds.offer_id
      where (o.valid_from is null or o.valid_from <= ${asOf})
        and (o.valid_to is null or o.valid_to >= ${asOf})
        and not o.is_superseded
    `,
  ]);
  const storesByOffer = new Map<string, string[]>();
  for (const row of offerStoreRows) {
    if (row.channel !== "in_store") continue;
    storesByOffer.set(row.offer_id, [...(storesByOffer.get(row.offer_id) ?? []), row.store_id]);
  }
  const onlineScopes = new Map<string, OnlineOfferScope[]>();
  for (const row of offerStoreRows) {
    if (row.channel !== "online") continue;
    const current = onlineScopes.get(row.offer_id) ?? [];
    const storeIds = offerStoreRows.filter((item) => item.offer_id === row.offer_id && item.channel === "online").map((item) => item.store_id);
    onlineScopes.set(row.offer_id, current.some((scope) => scope.type === "pickup") ? current : [...current, { type: "pickup", storeIds }]);
  }
  for (const row of deliveryRows) {
    const scope: OnlineOfferScope = row.scope_type === "national"
      ? { type: "national_delivery" }
      : { type: "cap_delivery", caps: row.cap === null ? [] : [row.cap] };
    onlineScopes.set(row.offer_id, [...(onlineScopes.get(row.offer_id) ?? []), scope]);
  }
  return {
    products: productRows.map((row) => ({
      id: row.id,
      category: row.category,
      brand: row.brand,
      productLine: row.product_line,
      variant: row.variant,
      facets: row.facets,
      comparisonUnit: row.comparison_unit,
    })),
    aliases: aliasRows.map((row) => ({ id: row.id, productId: row.product_id, rawTitle: row.raw_title })),
    stores: storeRows.map((row) => ({
      id: row.id,
      coordinates: { latitude: row.lat, longitude: row.lon },
      active: !row.is_closed,
    })),
    offers: offerRows.map((row) => ({
      id: row.id,
      aliasId: row.product_alias_id,
      unitPrice: row.effective_unit_price === null || row.unit_price_unit === null
        ? null
        : { value: Number(row.effective_unit_price), unit: row.unit_price_unit },
      channel: row.channel,
      validFrom: row.valid_from,
      validTo: row.valid_to,
      eligibleStoreIds: storesByOffer.get(row.id) ?? [],
      onlineScopes: onlineScopes.get(row.id) ?? [],
      sourceId: row.source_id,
      firstSeen: row.first_seen,
      basePriceCents: row.base_price_cents,
      promoPriceCents: row.promo_price_cents,
      effectiveTotalPriceCents: row.effective_total_price_cents,
      mechanicCode: row.mechanic_code,
      paidQuantity: row.paid_quantity,
      receivedQuantity: row.received_quantity,
      totalBaseQuantity: row.total_base_quantity === null ? null : Number(row.total_base_quantity),
      quantityUnit: row.quantity_unit,
      conditions: row.conditions,
    })),
  };
}

function matchingProfile(profile: { cap: string | null; radiusKm: number }, coordinates: { lat: number; lon: number } | null): MatchingProfile {
  return {
    cap: profile.cap,
    coordinates: coordinates ? { latitude: coordinates.lat, longitude: coordinates.lon } : null,
    defaultRadiusKm: profile.radiusKm,
  };
}

function matchingWatch(watch: WatchRecord): WatchItem {
  return {
    id: watch.id,
    basis: watch.matchBasis,
    productId: watch.productId,
    category: watch.category,
    brand: watch.brand,
    facets: watch.facets,
    recurrence: watch.recurrence,
    target: watch.targetUnitPrice === null || watch.targetBehavior === null
      ? null
      : { value: watch.targetUnitPrice, unit: watch.comparisonUnit, behavior: watch.targetBehavior },
    channel: watch.channel,
    location: { mode: watch.locationMode, radiusKm: watch.customRadiusKm },
    discoveryPolicy: watch.discoveryPolicy,
  };
}

async function watchPreferences(sql: QuerySql, userId: string, watchId: string): Promise<WatchPreference[]> {
  const rows = await sql<{ product_id: string | null; brand_key: string | null; decision: "keep" | "reject" }[]>`
    select product_id, brand_key, decision from watch_preferences where user_id = ${userId} and watch_id = ${watchId}
  `;
  const preferences: WatchPreference[] = [];
  for (const row of rows) {
    if (row.product_id) {
      preferences.push({ watchId, targetType: "product", targetId: row.product_id, decision: row.decision });
    } else if (row.brand_key) {
      preferences.push({ watchId, targetType: "brand", targetId: row.brand_key, decision: row.decision });
    }
  }
  return preferences;
}

async function identityDecisions(sql: QuerySql, userId: string, watchId: string): Promise<WatchIdentityDecision[]> {
  const rows = await sql<{ alias_id: string; decision: "confirmed" | "rejected" }[]>`
    select alias_id, decision from watch_identity_decisions where user_id = ${userId} and watch_id = ${watchId}
  `;
  return rows.map((row) => ({ watchId, aliasId: row.alias_id, decision: row.decision }));
}

function comparisonGroup(result: MatchResult): string | null {
  if (result.basis !== "generic" || !result.brand || !result.comparisonUnit) return null;
  return JSON.stringify([normalizeMatchText(result.brand), normalizeMatchText(result.comparisonUnit)]);
}

function commercialKey(offer: OfferContext, result: MatchResult): string {
  return `volantini-watch:commercial:v1:${JSON.stringify([
    offer.sourceId,
    result.productId ?? result.aliasId,
    offer.channel,
    offer.mechanicCode,
    offer.paidQuantity,
    offer.receivedQuantity,
    offer.totalBaseQuantity,
    offer.conditions,
  ])}`;
}

function scopeForGroup(
  offers: readonly OfferContext[],
  watch: WatchItem,
  profile: MatchingProfile,
  stores: Store[],
): { key: string; storeCount: number } {
  const allowed = getEligibleStoreIds(stores, profile, watch.location);
  if (offers.every((offer) => offer.channel === "in_store")) {
    const eligible = [
      ...new Set(
        offers.flatMap((offer) => eligibleStoreIntersection(offer.eligibleStoreIds, allowed)),
      ),
    ].sort();
    return { key: `stores:${JSON.stringify(eligible)}`, storeCount: eligible.length };
  }
  const parts = new Set<string>();
  const pickupStores = new Set<string>();
  for (const offer of offers) {
    for (const scope of offer.onlineScopes) {
      if (scope.type === "national_delivery") parts.add("national");
      if (scope.type === "cap_delivery" && profile.cap && scope.caps.includes(profile.cap)) {
        parts.add(`cap:${profile.cap}`);
      }
      if (scope.type === "pickup") {
        for (const storeId of eligibleStoreIntersection(scope.storeIds, allowed)) {
          pickupStores.add(storeId);
        }
      }
    }
  }
  if (pickupStores.size > 0) {
    parts.add(`pickup:${JSON.stringify([...pickupStores].sort())}`);
  }
  return { key: `online:${[...parts].sort().join("|")}`, storeCount: pickupStores.size };
}

interface EquivalentMatchGroup {
  representative: MatchResult;
  offers: OfferContext[];
}

/**
 * Fold store-specific rows describing the same commercial offer into one
 * presentation group while retaining the individual rows for historical scope.
 */
function groupEquivalentMatches(
  results: readonly MatchResult[],
  offersById: ReadonlyMap<string, OfferContext>,
): EquivalentMatchGroup[] {
  const groups = new Map<string, EquivalentMatchGroup>();
  for (const result of results) {
    const offer = offersById.get(result.offerId);
    if (!offer) continue;
    const key = equivalentOfferGroupKey({
      sourceId: offer.sourceId,
      aliasId: offer.aliasId,
      outcome: result.outcome,
      productId: result.productId,
      promotedFromAlternative: result.promotedFromAlternative,
      targetMet: result.targetMet,
      channel: offer.channel,
      basePriceCents: offer.basePriceCents,
      promoPriceCents: offer.promoPriceCents,
      effectiveTotalPriceCents: offer.effectiveTotalPriceCents,
      unitPriceValue: offer.unitPrice?.value ?? null,
      unitPriceUnit: offer.unitPrice?.unit ?? null,
      mechanicCode: offer.mechanicCode,
      paidQuantity: offer.paidQuantity,
      receivedQuantity: offer.receivedQuantity,
      totalBaseQuantity: offer.totalBaseQuantity,
      quantityUnit: offer.quantityUnit,
      validFrom: offer.validFrom,
      validTo: offer.validTo,
      conditions: offer.conditions,
    });
    const existing = groups.get(key);
    if (existing) {
      existing.offers.push(offer);
    } else {
      groups.set(key, { representative: result, offers: [offer] });
    }
  }
  return [...groups.values()];
}

interface PreviousAlert {
  id: string;
  scope_key: string;
  effective_unit_price: string | null;
  unit_price_unit: string | null;
  effective_total_price_cents: number | null;
  total_base_quantity: string | null;
  quantity_unit: string | null;
  valid_from: string | null;
  valid_to: string | null;
  created_at: Date;
  offer_valid_to: string | null;
}

function storeScope(key: string): Set<string> {
  if (!key.startsWith("stores:")) return new Set();
  try {
    const parsed: unknown = JSON.parse(key.slice("stores:".length));
    return new Set(Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string") : []);
  } catch {
    return new Set();
  }
}

function onlineScope(key: string): { national: boolean; caps: Set<string>; pickupStores: Set<string> } {
  const result = { national: false, caps: new Set<string>(), pickupStores: new Set<string>() };
  if (!key.startsWith("online:")) return result;
  for (const part of key.slice("online:".length).split("|")) {
    if (part === "national") result.national = true;
    if (part.startsWith("cap:")) result.caps.add(part.slice(4));
    if (part.startsWith("pickup:")) {
      for (const storeId of storeScope(`stores:${part.slice("pickup:".length)}`)) result.pickupStores.add(storeId);
    }
  }
  return result;
}

function hasAddedAvailability(previousKey: string, currentKey: string): boolean {
  if (previousKey.startsWith("stores:") && currentKey.startsWith("stores:")) {
    const previous = storeScope(previousKey);
    return [...storeScope(currentKey)].some((storeId) => !previous.has(storeId));
  }
  if (previousKey.startsWith("online:") && currentKey.startsWith("online:")) {
    const previous = onlineScope(previousKey);
    const current = onlineScope(currentKey);
    return (current.national && !previous.national) ||
      [...current.caps].some((cap) => !previous.caps.has(cap)) ||
      [...current.pickupStores].some((storeId) => !previous.pickupStores.has(storeId));
  }
  return true;
}

function isLowerPrice(offer: OfferContext, previous: PreviousAlert): boolean {
  const currentUnit = offer.unitPrice?.value ?? null;
  const previousUnit = previous.effective_unit_price === null ? null : Number(previous.effective_unit_price);
  if (currentUnit !== null && previousUnit !== null) {
    return offer.unitPrice?.unit === previous.unit_price_unit && currentUnit < previousUnit;
  }
  if (currentUnit !== null || previousUnit !== null || previous.effective_total_price_cents === null) {
    return false;
  }
  const previousQuantity = previous.total_base_quantity === null ? null : Number(previous.total_base_quantity);
  return offer.totalBaseQuantity !== null &&
    previousQuantity !== null &&
    offer.totalBaseQuantity === previousQuantity &&
    offer.quantityUnit !== null &&
    offer.quantityUnit === previous.quantity_unit &&
    offer.effectiveTotalPriceCents !== null &&
    offer.effectiveTotalPriceCents < previous.effective_total_price_cents;
}

async function shouldAlert(
  sql: TransactionSql,
  input: {
    userId: string;
    watch: WatchRecord;
    matchId: string;
    offer: OfferContext;
    result: MatchResult;
    commercialKey: string;
    scopeKey: string;
    group: string | null;
    asOf: string;
  },
): Promise<boolean> {
  const [existing] = await sql<{ id: string }[]>`
    select id from alert_events
    where user_id = ${input.userId} and watch_id = ${input.watch.id}
      and match_id = ${input.matchId} and scope_key = ${input.scopeKey}
  `;
  if (existing) return false;
  const [previous] = await sql<PreviousAlert[]>`
    select ae.id, ae.scope_key, ae.effective_unit_price, ae.unit_price_unit, ae.effective_total_price_cents,
      ae.total_base_quantity, ae.quantity_unit,
      ae.valid_from::text as valid_from, ae.valid_to::text as valid_to, ae.created_at,
      previous_offer.valid_to::text as offer_valid_to
    from alert_events ae
    join watch_matches previous_match on previous_match.id = ae.match_id
    join offers previous_offer on previous_offer.id = previous_match.offer_id
    where ae.user_id = ${input.userId} and ae.watch_id = ${input.watch.id}
      and ae.commercial_key = ${input.commercialKey} and ae.scope_key = ${input.scopeKey}
    order by ae.created_at desc, ae.id desc limit 1
  `;
  if (previous) {
    if (isLowerPrice(input.offer, previous)) return true;
    // Only an unchanged start date is evidence of the same promotion being edited.
    // A different overlapping start is a distinct eligible offer, not an extension.
    if (input.offer.validFrom === previous.valid_from) return false;
    if (input.offer.validFrom !== null && previous.valid_to !== null && input.offer.validFrom > previous.valid_to) {
      return input.watch.recurrence === "recurring";
    }
    return true;
  }
  const [previousScope] = await sql<PreviousAlert[]>`
    select ae.id, ae.scope_key, ae.effective_unit_price, ae.unit_price_unit, ae.effective_total_price_cents,
      ae.total_base_quantity, ae.quantity_unit,
      ae.valid_from::text as valid_from, ae.valid_to::text as valid_to, ae.created_at,
      previous_offer.valid_to::text as offer_valid_to
    from alert_events ae
    join watch_matches previous_match on previous_match.id = ae.match_id
    join offers previous_offer on previous_offer.id = previous_match.offer_id
    where ae.user_id = ${input.userId} and ae.watch_id = ${input.watch.id}
      and ae.commercial_key = ${input.commercialKey}
    order by ae.created_at desc, ae.id desc limit 1
  `;
  if (previousScope) {
    if (isLowerPrice(input.offer, previousScope)) return true;
    if (input.offer.validFrom !== previousScope.valid_from) {
      if (input.offer.validFrom !== null && previousScope.valid_to !== null && input.offer.validFrom > previousScope.valid_to) {
        return input.watch.recurrence === "recurring" || hasAddedAvailability(previousScope.scope_key, input.scopeKey);
      }
      return true;
    }
    return hasAddedAvailability(previousScope.scope_key, input.scopeKey);
  }
  if (input.watch.matchBasis === "generic" && input.group !== null) {
    const [expiredRepresentative] = await sql<PreviousAlert[]>`
      select ae.id, ae.scope_key, ae.effective_unit_price, ae.unit_price_unit, ae.effective_total_price_cents,
      ae.total_base_quantity, ae.quantity_unit,
        ae.valid_from::text as valid_from, ae.valid_to::text as valid_to, ae.created_at,
      previous_offer.valid_to::text as offer_valid_to
      from alert_events ae
      join watch_matches previous_match on previous_match.id = ae.match_id
      join offers previous_offer on previous_offer.id = previous_match.offer_id
      where ae.user_id = ${input.userId} and ae.watch_id = ${input.watch.id}
        and ae.scope_key = ${input.scopeKey} and previous_match.comparison_group = ${input.group}
        and previous_offer.valid_to < ${input.asOf}
      order by ae.created_at desc, ae.id desc limit 1
    `;
    if (
      expiredRepresentative?.offer_valid_to &&
      input.offer.firstSeen.toISOString().slice(0, 10) <= expiredRepresentative.offer_valid_to &&
      !isLowerPrice(input.offer, expiredRepresentative)
    ) {
      return false;
    }
  }
  return true;
}

export interface MatchingSummary {
  watches: number;
  matches: number;
  alerts: number;
}

async function withMatchingTransaction<T>(
  sql: QuerySql,
  work: (transaction: TransactionSql) => Promise<T>,
): Promise<T> {
  const root = sql as Sql;
  if (typeof root.begin === "function") return root.begin(work);
  return work(sql as TransactionSql);
}

export async function matchOwnerWatches(
  sql: QuerySql,
  userId: string,
  asOf: string,
): Promise<MatchingSummary> {
  const profile = await getProfile(sql, userId);
  if (!profile) return { watches: 0, matches: 0, alerts: 0 };
  const [coordinates] = profile.cap
    ? await sql<{ lat: number; lon: number }[]>`select lat, lon from cap_centroids where cap = ${profile.cap}`
    : [null];
  const ownerProfile = matchingProfile(profile, coordinates ?? null);
  const watches = (await listWatches(sql, userId)).filter((watch) => watch.status === "active");
  const publicData = await loadPublicMatchingData(sql, asOf);
  let matchCount = 0;
  let alertCount = 0;
  for (const watch of watches) {
    const exclusions = await sql<{ source_id: string }[]>`
      select source_id from chain_exclusions
      where user_id = ${userId} and (watch_id is null or watch_id = ${watch.id})
    `;
    const excluded = new Set(exclusions.map((row) => row.source_id));
    const watchInput = matchingWatch(watch);
    const [preferences, decisions] = await Promise.all([
      watchPreferences(sql, userId, watch.id),
      identityDecisions(sql, userId, watch.id),
    ]);
    const watchOffers = publicData.offers.filter((offer) => !excluded.has(offer.sourceId));
    const offersById = new Map(watchOffers.map((offer) => [offer.id, offer]));
    const results = matchWatchOffers({
      watch: watchInput,
      products: publicData.products,
      aliases: publicData.aliases,
      offers: watchOffers,
      stores: publicData.stores,
      profile: ownerProfile,
      preferences,
      identityDecisions: decisions,
      asOf,
    });
    const equivalentGroups = groupEquivalentMatches(results, offersById);
    const groupByOfferId = new Map<string, EquivalentMatchGroup>();
    for (const group of equivalentGroups) {
      for (const groupedOffer of group.offers) groupByOfferId.set(groupedOffer.id, group);
    }
    const displayResults = equivalentGroups.map((group) => group.representative);
    const alertRepresentatives = watch.matchBasis === "generic"
      ? aggregateGenericMatches(displayResults)
      : displayResults;
    const alertOfferIds = new Set(alertRepresentatives.map((result) => result.offerId));
    matchCount += results.length;
    alertCount += await withMatchingTransaction(sql, async (transaction) => {
      await transaction`select pg_advisory_xact_lock(hashtext(${watch.id}))`;
      await transaction`
        update watch_matches set is_current = false where user_id = ${userId} and watch_id = ${watch.id}
      `;
      let inserted = 0;
      for (const result of results) {
        const offer = offersById.get(result.offerId);
        if (!offer) continue;
        const equivalentGroup = groupByOfferId.get(result.offerId) ?? {
          representative: result,
          offers: [offer],
        };
        const scope = scopeForGroup(equivalentGroup.offers, watchInput, ownerProfile, publicData.stores);
        const group = comparisonGroup(result);
        const evidence = result.promotedFromAlternative
          ? watch.discoveryPolicy === "open" ? "open_discovery" : "personal_keep"
          : result.outcome === "needs_verification"
            ? "unresolved_structured_identity"
            : result.outcome === "alternative"
              ? "comparable_alternative"
              : result.productId === null
                ? result.basis === "brand"
                  ? "unresolved_brand_title"
                  : "unresolved_generic_title"
                : "confirmed_structured_identity";
        const [match] = await transaction<{ id: string }[]>`
          insert into watch_matches (
            user_id, watch_id, offer_id, outcome, target_met, evidence_code,
            comparison_group, eligible_store_count, promoted_from_alternative
          ) values (
            ${userId}, ${watch.id}, ${offer.id}, ${result.outcome}, ${result.targetMet},
            ${evidence}, ${group}, ${scope.storeCount}, ${result.promotedFromAlternative}
          )
          on conflict (watch_id, offer_id) do update set
            outcome = excluded.outcome, target_met = excluded.target_met,
            evidence_code = excluded.evidence_code, comparison_group = excluded.comparison_group,
            eligible_store_count = excluded.eligible_store_count,
            promoted_from_alternative = excluded.promoted_from_alternative,
            is_current = true, last_matched_at = now()
          returning id
        `;
        if (!match || !alertOfferIds.has(offer.id)) continue;
        const family = commercialKey(offer, result);
        const notify = await shouldAlert(transaction, {
          userId,
          watch,
          matchId: match.id,
          offer,
          result,
          commercialKey: family,
          scopeKey: scope.key,
          group,
          asOf,
        });
        if (!notify) continue;
        const insertedAlert = await transaction<{ id: string }[]>`
          insert into alert_events (
            user_id, watch_id, match_id, commercial_key, scope_key,
            effective_unit_price, unit_price_unit, effective_total_price_cents,
            total_base_quantity, quantity_unit, valid_from, valid_to
          ) values (
            ${userId}, ${watch.id}, ${match.id}, ${family}, ${scope.key},
            ${offer.unitPrice?.value ?? null}, ${offer.unitPrice?.unit ?? null}, ${offer.effectiveTotalPriceCents},
            ${offer.totalBaseQuantity}, ${offer.quantityUnit}, ${offer.validFrom}, ${offer.validTo}
          )
          on conflict (watch_id, match_id, scope_key) do nothing returning id
        `;
        if (insertedAlert.length > 0) inserted += 1;
      }
      return inserted;
    });
  }
  return { watches: watches.length, matches: matchCount, alerts: alertCount };
}
