import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sql } from "postgres";
import {
  createCriteriaWatch,
  createExactWatch,
  defaultWatchOptions,
  setChainExclusion,
  setProfileCap,
  setProfileRadius,
  setWatchPreference,
  startOwner,
  updateWatchOptions,
  type WatchOptions,
} from "./owner-repository.js";
import { matchOwnerWatches } from "./matching-repository.js";
import { createTestDatabase, type TestDatabase } from "./test-utils.js";

const testUrl = process.env.TEST_DATABASE_URL;
const describeDatabase = testUrl ? describe : describe.skip;
const sourceA = "fixture-source-a";
const sourceB = "fixture-source-b";
const asOf = "2026-12-10";

let database: TestDatabase | undefined;
let sql: Sql;
let nearStoreId: string;
let farStoreId: string;
const publicationIds = new Map<string, string>();

interface MatchRow {
  offer_id: string;
  outcome: "direct" | "needs_verification" | "alternative";
  evidence_code: string;
  eligible_store_count: number;
}

function watchOptions(overrides: Partial<WatchOptions> = {}): WatchOptions {
  return {
    ...defaultWatchOptions,
    locationMode: "anywhere",
    discoveryPolicy: "strict",
    ...overrides,
  };
}

function exactInput(key: string, category = `Synthetic category ${key}`) {
  return {
    category,
    brand: `Synthetic brand ${key}`,
    productLine: `Synthetic line ${key}`,
    variant: "Original formulation",
    facets: { intended_use: "synthetic use" },
    comparisonUnit: "eur_per_kg" as const,
  };
}

async function createOwner(telegramUserId: string) {
  const profile = await startOwner(sql, {
    telegramUserId,
    telegramChatId: telegramUserId,
    ownerTelegramId: telegramUserId,
  });
  if (!profile) throw new Error("Fixture owner was not created");
  expect((await setProfileCap(sql, profile.id, "00000"))?.cap).toBe("00000");
  expect((await setProfileRadius(sql, profile.id, 15))?.radiusKm).toBe(15);
  return profile;
}

async function seedProduct(input: {
  key: string;
  category: string;
  brand: string;
  comparisonUnit?: "eur_per_kg" | "eur_per_l";
}) {
  const comparisonUnit = input.comparisonUnit ?? "eur_per_kg";
  const [product] = await sql<{ id: string }[]>`
    insert into products (
      category, category_key, brand, brand_key, product_line, product_line_key,
      variant, variant_key, facets, comparison_unit, identity_key
    ) values (
      ${input.category}, ${input.category.toLowerCase()},
      ${input.brand}, ${input.brand.toLowerCase()},
      ${`Line ${input.key}`}, ${`line ${input.key}`},
      'Synthetic variant', 'synthetic variant', '{"intended_use":"synthetic use"}'::jsonb,
      ${comparisonUnit}, ${`fixture-product:${input.key}`}
    ) returning id
  `;
  if (!product) throw new Error("Fixture product was not created");
  return product.id;
}

async function seedAlias(input: {
  key: string;
  title: string;
  productId: string | null;
  sourceId?: string;
}) {
  const sourceId = input.sourceId ?? sourceA;
  const [alias] = await sql<{ id: string }[]>`
    insert into product_aliases (
      source_id, product_code, raw_title, product_id, confirmed_at
    ) values (
      ${sourceId}, ${input.key}, ${input.title}, ${input.productId},
      ${input.productId === null ? null : "2026-01-01T00:00:00Z"}
    ) returning id
  `;
  if (!alias) throw new Error("Fixture alias was not created");
  return alias.id;
}

async function seedOffer(input: {
  key: string;
  aliasId: string;
  sourceId?: string;
  unitPrice?: number | null;
  unit?: "eur_per_kg" | "eur_per_l";
  totalCents?: number;
  channel?: "in_store" | "online";
  validFrom?: string;
  validTo?: string;
  storeIds?: string[];
  delivery?: "national" | "cap";
  firstSeen?: string;
}) {
  const sourceId = input.sourceId ?? sourceA;
  const publicationId = publicationIds.get(sourceId);
  if (!publicationId) throw new Error(`Missing fixture publication for ${sourceId}`);
  const unitPrice = input.unitPrice === undefined ? 1 : input.unitPrice;
  const totalCents = input.totalCents ?? Math.round((unitPrice ?? 1) * 100);
  const channel = input.channel ?? "in_store";
  const [offer] = await sql<{ id: string }[]>`
    insert into offers (
      publication_id, source_offer_id, product_code, raw_title,
      base_price_cents, effective_total_price_cents,
      effective_unit_price, unit_price_unit, product_alias_id, channel,
      valid_from, valid_to, offer_key, first_seen, last_seen
    ) values (
      ${publicationId}, ${input.key}, ${input.key}, ${`Synthetic offer ${input.key}`},
      ${totalCents}, ${totalCents}, ${unitPrice}, ${input.unit ?? "eur_per_kg"},
      ${input.aliasId}, ${channel}, ${input.validFrom ?? "2026-12-01"},
      ${input.validTo ?? "2026-12-31"}, ${input.key},
      ${input.firstSeen ?? "2026-12-01T00:00:00Z"},
      ${input.firstSeen ?? "2026-12-01T00:00:00Z"}
    ) returning id
  `;
  if (!offer) throw new Error("Fixture offer was not created");
  if (channel === "in_store") {
    for (const storeId of input.storeIds ?? [nearStoreId]) {
      await sql`insert into offer_stores (offer_id, store_id) values (${offer.id}, ${storeId})`;
    }
  }
  if (input.delivery) {
    await sql`
      insert into offer_delivery_scopes (offer_id, scope_type, cap)
      values (${offer.id}, ${input.delivery}, ${input.delivery === "cap" ? "00000" : null})
    `;
  }
  return offer.id;
}

async function matchRows(watchId: string): Promise<MatchRow[]> {
  return sql<MatchRow[]>`
    select offer_id, outcome, evidence_code, eligible_store_count
    from watch_matches where watch_id = ${watchId} order by offer_id
  `;
}

async function alertOfferIds(watchId: string): Promise<string[]> {
  const rows = await sql<{ offer_id: string }[]>`
    select wm.offer_id from alert_events ae
    join watch_matches wm on wm.id = ae.match_id
    where ae.watch_id = ${watchId}
  `;
  return rows.map((row) => row.offer_id).sort();
}

function sorted(values: string[]): string[] {
  return [...values].sort();
}

describeDatabase("matching repository integration", () => {
  beforeAll(async () => {
    database = await createTestDatabase(testUrl!);
    sql = database.sql;
    await database.migrate();
    await sql`
      insert into sources (id, terms_status) values
      (${sourceA}, 'terms_not_found'), (${sourceB}, 'terms_not_found')
    `;
    await sql`insert into cap_centroids (cap, lat, lon) values ('00000', 45, 9)`;
    const [nearStore] = await sql<{ id: string }[]>`
      insert into stores (source_id, external_id, name, lat, lon)
      values (${sourceA}, 'near', 'Synthetic near store', 45, 9) returning id
    `;
    const [farStore] = await sql<{ id: string }[]>`
      insert into stores (source_id, external_id, name, lat, lon)
      values (${sourceB}, 'far', 'Synthetic far store', 46, 9) returning id
    `;
    if (!nearStore || !farStore) throw new Error("Fixture stores were not created");
    nearStoreId = nearStore.id;
    farStoreId = farStore.id;
    for (const [sourceId, storeId] of [[sourceA, nearStoreId], [sourceB, farStoreId]] as const) {
      const [publication] = await sql<{ id: string }[]>`
        insert into publications (source_id, store_id, external_id, title, source_url)
        values (
          ${sourceId}, ${storeId}, 'fixture-publication', 'Synthetic publication',
          ${`https://example.invalid/${sourceId}`}
        ) returning id
      `;
      if (!publication) throw new Error("Fixture publication was not created");
      publicationIds.set(sourceId, publication.id);
    }
  });

  afterAll(async () => {
    await database?.close();
  });

  it("keeps confirmed exact matches direct, fuzzy candidates unresolved, and wrong variants out", async () => {
    const profile = await createOwner("2001");
    const watch = await createExactWatch(sql, profile.id, exactInput("identity"));
    const directAlias = await seedAlias({
      key: "identity-direct",
      title: "Confirmed structured identity",
      productId: watch.productId,
    });
    const fuzzyAlias = await seedAlias({
      key: "identity-fuzzy",
      title: `Synthetic brand identity Synthetic line identity Original formulation 500 g`,
      productId: null,
    });
    const wrongProductId = await seedProduct({
      key: "identity-wrong",
      category: watch.category,
      brand: watch.brand!,
    });
    const wrongAlias = await seedAlias({
      key: "identity-wrong",
      title: "Structured wrong variant",
      productId: wrongProductId,
    });
    const directOffer = await seedOffer({ key: "identity-direct-offer", aliasId: directAlias });
    const fuzzyOffer = await seedOffer({ key: "identity-fuzzy-offer", aliasId: fuzzyAlias });
    const wrongOffer = await seedOffer({ key: "identity-wrong-offer", aliasId: wrongAlias });

    await expect(matchOwnerWatches(sql, profile.id, asOf)).resolves.toEqual({
      watches: 1,
      matches: 2,
      alerts: 2,
    });
    const rows = await matchRows(watch.id);
    expect(rows.map((row) => row.offer_id)).toEqual(sorted([directOffer, fuzzyOffer]));
    expect(rows.find((row) => row.offer_id === directOffer)).toMatchObject({
      outcome: "direct",
      evidence_code: "confirmed_structured_identity",
    });
    expect(rows.find((row) => row.offer_id === fuzzyOffer)).toMatchObject({
      outcome: "needs_verification",
      evidence_code: "unresolved_structured_identity",
    });
    expect(rows.some((row) => row.offer_id === wrongOffer)).toBe(false);
  });

  it("uses the CAP radius for near/far stores and expands to anywhere", async () => {
    const profile = await createOwner("2002");
    const options = watchOptions({ locationMode: "default" });
    const watch = await createExactWatch(sql, profile.id, {
      ...exactInput("radius"),
      options,
    });
    const nearAlias = await seedAlias({
      key: "radius-near",
      title: "Near synthetic offer",
      productId: watch.productId,
    });
    const farAlias = await seedAlias({
      key: "radius-far",
      title: "Far synthetic offer",
      productId: watch.productId,
      sourceId: sourceB,
    });
    const nearOffer = await seedOffer({
      key: "radius-near-offer",
      aliasId: nearAlias,
      storeIds: [nearStoreId],
    });
    const farOffer = await seedOffer({
      key: "radius-far-offer",
      aliasId: farAlias,
      sourceId: sourceB,
      storeIds: [farStoreId],
    });

    await expect(matchOwnerWatches(sql, profile.id, asOf)).resolves.toEqual({
      watches: 1,
      matches: 1,
      alerts: 1,
    });
    expect((await matchRows(watch.id)).map((row) => row.offer_id)).toEqual([nearOffer]);

    await updateWatchOptions(sql, profile.id, watch.id, { ...options, locationMode: "anywhere" });
    await expect(matchOwnerWatches(sql, profile.id, asOf)).resolves.toEqual({
      watches: 1,
      matches: 2,
      alerts: 1,
    });
    expect((await matchRows(watch.id)).map((row) => row.offer_id)).toEqual(sorted([nearOffer, farOffer]));
    expect(await alertOfferIds(watch.id)).toEqual(sorted([nearOffer, farOffer]));
  });

  it("applies account and watch chain exclusions without removing public facts", async () => {
    const profile = await createOwner("2003");
    const watch = await createExactWatch(sql, profile.id, {
      ...exactInput("chains"),
      options: watchOptions(),
    });
    const aliasA = await seedAlias({
      key: "chains-a",
      title: "Synthetic chain A",
      productId: watch.productId,
    });
    const aliasB = await seedAlias({
      key: "chains-b",
      title: "Synthetic chain B",
      productId: watch.productId,
      sourceId: sourceB,
    });
    const offerA = await seedOffer({ key: "chains-a-offer", aliasId: aliasA });
    const offerB = await seedOffer({
      key: "chains-b-offer",
      aliasId: aliasB,
      sourceId: sourceB,
      storeIds: [farStoreId],
    });
    await setChainExclusion(sql, profile.id, sourceA, true);
    await setChainExclusion(sql, profile.id, sourceB, true, watch.id);

    await expect(matchOwnerWatches(sql, profile.id, asOf)).resolves.toEqual({
      watches: 1,
      matches: 0,
      alerts: 0,
    });
    const publicOffers = await sql<{ id: string }[]>`
      select id from offers where id in (${offerA}, ${offerB}) order by id
    `;
    expect(publicOffers.map((row) => row.id)).toEqual(sorted([offerA, offerB]));

    const control = await createOwner("2004");
    const controlWatch = await createExactWatch(sql, control.id, {
      ...exactInput("chains"),
      options: watchOptions(),
    });
    await expect(matchOwnerWatches(sql, control.id, asOf)).resolves.toEqual({
      watches: 1,
      matches: 2,
      alerts: 2,
    });
    expect(await alertOfferIds(controlWatch.id)).toEqual(sorted([offerA, offerB]));
  });

  it("honors in_store, online, and both channel settings", async () => {
    const profile = await createOwner("2005");
    const input = exactInput("channels");
    const inStoreWatch = await createExactWatch(sql, profile.id, {
      ...input,
      options: watchOptions({ channel: "in_store" }),
    });
    const onlineWatch = await createExactWatch(sql, profile.id, {
      ...input,
      options: watchOptions({ channel: "online" }),
    });
    const bothWatch = await createExactWatch(sql, profile.id, {
      ...input,
      options: watchOptions({ channel: "both" }),
    });
    const storeAlias = await seedAlias({
      key: "channels-store",
      title: "Synthetic store channel",
      productId: inStoreWatch.productId,
    });
    const onlineAlias = await seedAlias({
      key: "channels-online",
      title: "Synthetic online channel",
      productId: inStoreWatch.productId,
    });
    const storeOffer = await seedOffer({ key: "channels-store-offer", aliasId: storeAlias });
    const onlineOffer = await seedOffer({
      key: "channels-online-offer",
      aliasId: onlineAlias,
      channel: "online",
      delivery: "national",
    });

    await expect(matchOwnerWatches(sql, profile.id, asOf)).resolves.toEqual({
      watches: 3,
      matches: 4,
      alerts: 4,
    });
    expect((await matchRows(inStoreWatch.id)).map((row) => row.offer_id)).toEqual([storeOffer]);
    expect((await matchRows(onlineWatch.id)).map((row) => row.offer_id)).toEqual([onlineOffer]);
    expect((await matchRows(bothWatch.id)).map((row) => row.offer_id)).toEqual(
      sorted([storeOffer, onlineOffer]),
    );
  });

  it("groups equivalent store-specific offers and alerts again only for added availability", async () => {
    const profile = await createOwner("2013");
    const watch = await createExactWatch(sql, profile.id, {
      ...exactInput("store-grouping"),
      options: watchOptions(),
    });
    const [secondStore] = await sql<{ id: string }[]>`
      insert into stores (source_id, external_id, name, lat, lon)
      values (${sourceA}, 'store-grouping-two', 'Synthetic second store', 45.01, 9.01) returning id
    `;
    const [thirdStore] = await sql<{ id: string }[]>`
      insert into stores (source_id, external_id, name, lat, lon)
      values (${sourceA}, 'store-grouping-three', 'Synthetic third store', 45.02, 9.02) returning id
    `;
    const alias = await seedAlias({
      key: "store-grouping-alias",
      title: "Synthetic grouped offer",
      productId: watch.productId,
    });
    const offerA = await seedOffer({ key: "store-group-a", aliasId: alias, storeIds: [nearStoreId] });
    const offerB = await seedOffer({ key: "store-group-b", aliasId: alias, storeIds: [secondStore!.id] });

    await expect(matchOwnerWatches(sql, profile.id, asOf)).resolves.toEqual({
      watches: 1,
      matches: 2,
      alerts: 1,
    });
    const rows = await matchRows(watch.id);
    expect(rows.map((row) => row.offer_id)).toEqual(sorted([offerA, offerB]));
    expect(rows.every((row) => row.eligible_store_count === 2)).toBe(true);
    expect(await alertOfferIds(watch.id)).toHaveLength(1);

    await expect(matchOwnerWatches(sql, profile.id, asOf)).resolves.toEqual({
      watches: 1,
      matches: 2,
      alerts: 0,
    });
    expect(await alertOfferIds(watch.id)).toHaveLength(1);

    await seedOffer({ key: "store-group-c", aliasId: alias, storeIds: [thirdStore!.id] });
    await expect(matchOwnerWatches(sql, profile.id, asOf)).resolves.toEqual({
      watches: 1,
      matches: 3,
      alerts: 1,
    });
    expect(await alertOfferIds(watch.id)).toHaveLength(2);
    expect((await matchRows(watch.id)).every((row) => row.eligible_store_count === 3)).toBe(true);
  });

  it("returns unresolved brand offers directly with distinct evidence", async () => {
    const profile = await createOwner("2015");
    const category = "Synthetic raw brand category";
    const brand = "Synthetic Raw Brand";
    const watch = await createCriteriaWatch(sql, profile.id, {
      matchBasis: "brand",
      category,
      brand,
      facets: {},
      comparisonUnit: "eur_per_l",
      options: watchOptions({ discoveryPolicy: "curated" }),
    });
    const alias = await seedAlias({
      key: "brand-unresolved",
      title: "SYNTHETIC RAW BRAND dentifricio formula 75 ml",
      productId: null,
    });
    const offerId = await seedOffer({
      key: "brand-unresolved-offer",
      aliasId: alias,
      unit: "eur_per_l",
      unitPrice: 3,
    });

    // The alias title must contain the structured category as well as the brand.
    await expect(matchOwnerWatches(sql, profile.id, asOf)).resolves.toEqual({
      watches: 1,
      matches: 0,
      alerts: 0,
    });
    expect(await alertOfferIds(watch.id)).toEqual([]);

    const matchingAlias = await seedAlias({
      key: "brand-unresolved-match",
      title: "SYNTHETIC RAW BRAND SYNTHETIC RAW BRAND CATEGORY formula 75 ml",
      productId: null,
    });
    const matchingOffer = await seedOffer({
      key: "brand-unresolved-match-offer",
      aliasId: matchingAlias,
      unit: "eur_per_l",
      unitPrice: 3,
    });
    await expect(matchOwnerWatches(sql, profile.id, asOf)).resolves.toEqual({
      watches: 1,
      matches: 1,
      alerts: 1,
    });
    expect(await matchRows(watch.id)).toEqual([{
      offer_id: matchingOffer,
      outcome: "direct",
      evidence_code: "unresolved_brand_title",
      eligible_store_count: 1,
    }]);
    expect(offerId).toBeDefined();
  });

  it("returns unresolved generic offers directly without catalogue confirmation", async () => {
    const profile = await createOwner("2014");
    const category = "Synthetic raw chips category";
    const watch = await createCriteriaWatch(sql, profile.id, {
      matchBasis: "generic",
      category,
      brand: null,
      facets: {},
      comparisonUnit: "eur_per_kg",
      options: watchOptions({ discoveryPolicy: "open" }),
    });
    const alias = await seedAlias({
      key: "generic-unresolved",
      title: "SYNTHETIC RAW CHIPS CATEGORY paprika 150 g",
      productId: null,
    });
    const offerId = await seedOffer({ key: "generic-unresolved-offer", aliasId: alias });

    await expect(matchOwnerWatches(sql, profile.id, asOf)).resolves.toEqual({
      watches: 1,
      matches: 1,
      alerts: 1,
    });
    expect(await matchRows(watch.id)).toEqual([{
      offer_id: offerId,
      outcome: "direct",
      evidence_code: "unresolved_generic_title",
      eligible_store_count: 1,
    }]);
    expect(await alertOfferIds(watch.id)).toEqual([offerId]);
  });

  it("alerts only generic best-per-brand/unit representatives and dedupes ordinary reruns", async () => {
    const profile = await createOwner("2006");
    const category = "Synthetic aggregation category";
    const watch = await createCriteriaWatch(sql, profile.id, {
      matchBasis: "generic",
      category,
      brand: null,
      facets: {},
      comparisonUnit: "eur_per_kg",
      options: watchOptions({ discoveryPolicy: "open" }),
    });
    const brandA = await seedProduct({ key: "aggregation-a", category, brand: "Synthetic Brand A" });
    const brandB = await seedProduct({ key: "aggregation-b", category, brand: "Synthetic Brand B" });
    const brandC = await seedProduct({
      key: "aggregation-c",
      category,
      brand: "Synthetic Brand C",
      comparisonUnit: "eur_per_l",
    });
    const aliasA = await seedAlias({ key: "aggregation-a", title: "A", productId: brandA });
    const aliasB = await seedAlias({ key: "aggregation-b", title: "B", productId: brandB });
    const aliasC = await seedAlias({ key: "aggregation-c", title: "C", productId: brandC });
    const expensiveA = await seedOffer({
      key: "aggregation-a-expensive",
      aliasId: aliasA,
      unitPrice: 2,
    });
    const bestA = await seedOffer({ key: "aggregation-a-best", aliasId: aliasA, unitPrice: 1.5 });
    const bestB = await seedOffer({ key: "aggregation-b-best", aliasId: aliasB, unitPrice: 1.2 });
    const bestC = await seedOffer({
      key: "aggregation-c-best",
      aliasId: aliasC,
      unitPrice: 0.8,
      unit: "eur_per_l",
    });

    await expect(matchOwnerWatches(sql, profile.id, asOf)).resolves.toEqual({
      watches: 1,
      matches: 4,
      alerts: 3,
    });
    expect(await alertOfferIds(watch.id)).toEqual(sorted([bestA, bestB, bestC]));
    expect(await alertOfferIds(watch.id)).not.toContain(expensiveA);

    await expect(matchOwnerWatches(sql, profile.id, asOf)).resolves.toEqual({
      watches: 1,
      matches: 4,
      alerts: 0,
    });
    expect(await matchRows(watch.id)).toHaveLength(4);
    expect(await alertOfferIds(watch.id)).toHaveLength(3);
  });

  it("creates a new alert for a lower price in the same commercial scope", async () => {
    const profile = await createOwner("2007");
    const watch = await createExactWatch(sql, profile.id, {
      ...exactInput("lower-price"),
      options: watchOptions(),
    });
    const aliasId = await seedAlias({
      key: "lower-price",
      title: "Synthetic lower price product",
      productId: watch.productId,
    });
    const initialOffer = await seedOffer({
      key: "lower-price-initial",
      aliasId,
      unitPrice: 2,
    });
    await matchOwnerWatches(sql, profile.id, asOf);
    const lowerOffer = await seedOffer({
      key: "lower-price-better",
      aliasId,
      unitPrice: 1.5,
    });

    await expect(matchOwnerWatches(sql, profile.id, asOf)).resolves.toEqual({
      watches: 1,
      matches: 2,
      alerts: 1,
    });
    expect(await alertOfferIds(watch.id)).toEqual(sorted([initialOffer, lowerOffer]));
    await seedOffer({
      key: "lower-price-incompatible-unit",
      aliasId,
      unitPrice: 0.5,
      unit: "eur_per_l",
    });
    await expect(matchOwnerWatches(sql, profile.id, asOf)).resolves.toEqual({
      watches: 1,
      matches: 3,
      alerts: 0,
    });
    expect(await alertOfferIds(watch.id)).toEqual(sorted([initialOffer, lowerOffer]));
  });

  it("suppresses validity extensions but alerts recurring watches for a new promotion window", async () => {
    const profile = await createOwner("2008");
    const watch = await createExactWatch(sql, profile.id, {
      ...exactInput("validity"),
      options: watchOptions({ recurrence: "recurring" }),
    });
    const aliasId = await seedAlias({
      key: "validity",
      title: "Synthetic validity product",
      productId: watch.productId,
    });
    const initialOffer = await seedOffer({
      key: "validity-initial",
      aliasId,
      validFrom: "2026-12-01",
      validTo: "2026-12-10",
    });
    await matchOwnerWatches(sql, profile.id, asOf);
    const extensionOffer = await seedOffer({
      key: "validity-extension",
      aliasId,
      validFrom: "2026-12-01",
      validTo: "2026-12-20",
    });

    await expect(matchOwnerWatches(sql, profile.id, asOf)).resolves.toEqual({
      watches: 1,
      matches: 2,
      alerts: 0,
    });
    expect(await alertOfferIds(watch.id)).toEqual([initialOffer]);
    expect(await alertOfferIds(watch.id)).not.toContain(extensionOffer);

    const newWindowOffer = await seedOffer({
      key: "validity-new-window",
      aliasId,
      validFrom: "2026-12-21",
      validTo: "2026-12-31",
    });
    await expect(matchOwnerWatches(sql, profile.id, "2026-12-21")).resolves.toEqual({
      watches: 1,
      matches: 1,
      alerts: 1,
    });
    expect(await alertOfferIds(watch.id)).toEqual(sorted([initialOffer, newWindowOffer]));
  });

  it("treats a changed overlapping start date as a distinct offer, not an extension", async () => {
    const profile = await createOwner("2012");
    const watch = await createExactWatch(sql, profile.id, exactInput("overlapping-window"));
    const aliasId = await seedAlias({
      key: "overlapping-window",
      title: "Synthetic overlapping promotion",
      productId: watch.productId,
    });
    const initialOffer = await seedOffer({
      key: "overlapping-initial",
      aliasId,
      validFrom: "2026-12-01",
      validTo: "2026-12-10",
    });
    await matchOwnerWatches(sql, profile.id, asOf);
    const overlappingOffer = await seedOffer({
      key: "overlapping-distinct",
      aliasId,
      validFrom: "2026-12-05",
      validTo: "2026-12-15",
    });
    await expect(matchOwnerWatches(sql, profile.id, asOf)).resolves.toEqual({
      watches: 1,
      matches: 2,
      alerts: 1,
    });
    expect(await alertOfferIds(watch.id)).toEqual(sorted([initialOffer, overlappingOffer]));
  });

  it("suppresses a generic replacement that surfaces only because the representative expired", async () => {
    const profile = await createOwner("2009");
    const category = "Synthetic expiry category";
    const watch = await createCriteriaWatch(sql, profile.id, {
      matchBasis: "generic",
      category,
      brand: null,
      facets: {},
      comparisonUnit: "eur_per_kg",
      options: watchOptions({ discoveryPolicy: "open" }),
    });
    const cheapProduct = await seedProduct({
      key: "expiry-cheap",
      category,
      brand: "Synthetic Shared Brand",
    });
    const survivingProduct = await seedProduct({
      key: "expiry-surviving",
      category,
      brand: "Synthetic Shared Brand",
    });
    const cheapAlias = await seedAlias({
      key: "expiry-cheap",
      title: "Cheap synthetic product",
      productId: cheapProduct,
    });
    const survivingAlias = await seedAlias({
      key: "expiry-surviving",
      title: "Surviving synthetic product",
      productId: survivingProduct,
    });
    const cheapOffer = await seedOffer({
      key: "expiry-cheap-offer",
      aliasId: cheapAlias,
      unitPrice: 1,
      validTo: "2026-12-20",
      firstSeen: "2026-12-01T00:00:00Z",
    });
    const survivingOffer = await seedOffer({
      key: "expiry-surviving-offer",
      aliasId: survivingAlias,
      unitPrice: 1.5,
      validTo: "2026-12-31",
      firstSeen: "2026-12-11T00:00:00Z",
    });

    await expect(matchOwnerWatches(sql, profile.id, "2026-12-12")).resolves.toEqual({
      watches: 1,
      matches: 2,
      alerts: 1,
    });
    expect(await alertOfferIds(watch.id)).toEqual([cheapOffer]);

    await expect(matchOwnerWatches(sql, profile.id, "2026-12-21")).resolves.toEqual({
      watches: 1,
      matches: 1,
      alerts: 0,
    });
    expect((await matchRows(watch.id)).map((row) => row.offer_id)).toContain(survivingOffer);
    expect(await alertOfferIds(watch.id)).toEqual([cheapOffer]);
  });

  it("promotes kept alternatives and filters rejected alternatives without duplicate alerts", async () => {
    const profile = await createOwner("2010");
    const input = exactInput("alternatives", "Synthetic alternatives category");
    const watch = await createExactWatch(sql, profile.id, {
      ...input,
      options: watchOptions({
        targetUnitPrice: 1,
        targetBehavior: "hard",
        discoveryPolicy: "curated",
      }),
    });
    const alternativeProduct = await seedProduct({
      key: "alternative-product",
      category: input.category,
      brand: "Synthetic Alternative Brand",
    });
    const alternativeAlias = await seedAlias({
      key: "alternative-alias",
      title: "Synthetic alternative",
      productId: alternativeProduct,
    });
    const alternativeOffer = await seedOffer({
      key: "alternative-offer",
      aliasId: alternativeAlias,
      unitPrice: 0.8,
    });

    await expect(matchOwnerWatches(sql, profile.id, asOf)).resolves.toEqual({
      watches: 1,
      matches: 1,
      alerts: 1,
    });
    expect((await matchRows(watch.id))[0]).toMatchObject({
      offer_id: alternativeOffer,
      outcome: "alternative",
      evidence_code: "comparable_alternative",
    });

    await setWatchPreference(sql, profile.id, watch.id, { productId: alternativeProduct }, "keep");
    await expect(matchOwnerWatches(sql, profile.id, asOf)).resolves.toEqual({
      watches: 1,
      matches: 1,
      alerts: 0,
    });
    expect((await matchRows(watch.id))[0]).toMatchObject({
      offer_id: alternativeOffer,
      outcome: "direct",
      evidence_code: "personal_keep",
    });
    expect(await alertOfferIds(watch.id)).toEqual([alternativeOffer]);

    await setWatchPreference(sql, profile.id, watch.id, { productId: alternativeProduct }, "reject");
    await expect(matchOwnerWatches(sql, profile.id, asOf)).resolves.toEqual({
      watches: 1,
      matches: 0,
      alerts: 0,
    });
    expect(await matchRows(watch.id)).toEqual([]);
    expect(await alertOfferIds(watch.id)).toEqual([]);
  });

  it("alerts when an existing offer becomes eligible at a new nearby store", async () => {
    const profile = await createOwner("2011");
    const watch = await createExactWatch(sql, profile.id, exactInput("scope-expansion"));
    const alias = await seedAlias({
      key: "scope-expansion-alias",
      title: "Synthetic scope expansion",
      productId: watch.productId,
    });
    const offer = await seedOffer({ key: "scope-expansion-offer", aliasId: alias });
    await expect(matchOwnerWatches(sql, profile.id, asOf)).resolves.toEqual({
      watches: 1,
      matches: 1,
      alerts: 1,
    });
    const [secondStore] = await sql<{ id: string }[]>`
      insert into stores (source_id, external_id, name, lat, lon)
      values (${sourceA}, 'near-two', 'Synthetic second near store', 45.001, 9.001) returning id
    `;
    await sql`insert into offer_stores (offer_id, store_id) values (${offer}, ${secondStore!.id})`;
    await expect(matchOwnerWatches(sql, profile.id, asOf)).resolves.toEqual({
      watches: 1,
      matches: 1,
      alerts: 1,
    });
    const scopes = await sql<{ scope_key: string }[]>`
      select scope_key from alert_events where watch_id = ${watch.id}
    `;
    expect(new Set(scopes.map((row) => row.scope_key)).size).toBe(2);
    await expect(matchOwnerWatches(sql, profile.id, asOf)).resolves.toEqual({
      watches: 1,
      matches: 1,
      alerts: 0,
    });
    await sql`delete from offer_stores where offer_id = ${offer} and store_id = ${nearStoreId}`;
    await expect(matchOwnerWatches(sql, profile.id, asOf)).resolves.toEqual({
      watches: 1,
      matches: 1,
      alerts: 0,
    });
    const lowerOffer = await seedOffer({
      key: "scope-shrink-lower-price",
      aliasId: alias,
      unitPrice: 0.5,
      storeIds: [secondStore!.id],
    });
    await expect(matchOwnerWatches(sql, profile.id, asOf)).resolves.toEqual({
      watches: 1,
      matches: 2,
      alerts: 1,
    });
    expect(await alertOfferIds(watch.id)).toContain(lowerOffer);
  });
});
