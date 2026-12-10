import { readFile } from "node:fs/promises";
import postgres, { type Sql } from "postgres";
import {
  ensureSource,
  finishSourceCheck,
  recordOffer,
  recordPublicationRun,
  setSourceEnabled,
  startSourceCheck,
  upsertPublication,
  upsertStore,
  type OfferRecord,
} from "./db/repository.js";
import { databaseUrlFromEnvironment, migrateDatabase } from "./db/migrate.js";
import { fixtureDirectory } from "./repo-root.js";
import { mapPilotOffer } from "./offer-mapper.js";
import { pilotChainSettings, pilotSourceId, type PilotChainSettings } from "./config.js";
import {
  buildDigitalGridUrl,
  parseDigitalGridResponse,
  parsePublications,
  parseStoresResponse,
  PilotChainAdapter,
  type PilotPublication,
} from "./sources/pilot-chain/index.js";

export interface ScanOptions {
  dryRun: boolean;
  fixture: boolean;
  productFilter?: string | null;
  env?: NodeJS.ProcessEnv;
}

export interface ScanSummary {
  source: string;
  mode: "fixture-dry-run" | "live-dry-run" | "live-persist";
  stores: number;
  publications: number;
  offers: number;
  inserted: number;
  seen: number;
  rejected: number;
  ignored: number;
  unitPriced: number;
  productQuery: string | null;
  productMatches: number;
  errors: string[];
  sampleOffers: OfferRecord[];
}

interface PublicationOutcome {
  offers: OfferRecord[];
  inserted: number;
  seen: number;
  rejected: number;
  ignored: number;
  errors: string[];
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function normalizedDisplayText(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function filterOffers(offers: OfferRecord[], query: string | null): OfferRecord[] {
  if (!query) return offers;
  const needle = normalizedDisplayText(query);
  return offers.filter((offer) =>
    normalizedDisplayText(`${offer.rawTitle} ${offer.productCode}`).includes(needle),
  );
}

function displayedOffers(offers: OfferRecord[], query: string | null): OfferRecord[] {
  return (query ? filterOffers(offers, query) : offers).slice(0, query ? 50 : 10);
}

function publicationSlug(publication: PilotPublication): string | null {
  const filename = new URL(publication.digitalGridUrl).pathname.split("/").pop();
  return filename ? filename.replace(/\.html$/, "").replace(/^volantino-digitale\./, "") : null;
}

async function runFixture(productFilter: string | null): Promise<ScanSummary> {
  const [storesJson, offersJson, publicationsHtml] = await Promise.all([
    readFile(`${fixtureDirectory}/stores.json`, "utf8"),
    readFile(`${fixtureDirectory}/offer-page.json`, "utf8"),
    readFile(`${fixtureDirectory}/publications.html`, "utf8"),
  ]);
  const store = parseStoresResponse(JSON.parse(storesJson))[0];
  if (!store) throw new Error("Fixture must contain one sample store");
  const publication = parsePublications(
    publicationsHtml,
    "https://source.invalid/it-it/promozioni/volantini.aaa.html",
  )[0];
  if (!publication) throw new Error("Fixture must contain one digital publication");
  const page = parseDigitalGridResponse(JSON.parse(offersJson));
  const offers = page.items.map((item) =>
    mapPilotOffer(item, {
      publicationId: "synthetic-publication-id",
      storeAbbrev: store.abbrev,
      storeId: "synthetic-store-id",
      fallbackValidFrom: publication.startDate,
      fallbackValidTo: publication.endDate,
    }),
  );
  return {
    source: pilotSourceId,
    mode: "fixture-dry-run",
    stores: 1,
    publications: 1,
    offers: offers.length,
    inserted: 0,
    seen: 0,
    rejected: page.invalidItems.length,
    ignored: page.ignoredItemCount,
    unitPriced: offers.filter((offer) => offer.effectiveUnitPrice !== null).length,
    productQuery: productFilter,
    productMatches: filterOffers(offers, productFilter).length,
    errors: [],
    sampleOffers: displayedOffers(offers, productFilter),
  };
}

async function processPublication(
  adapter: PilotChainAdapter,
  publication: PilotPublication,
  settings: PilotChainSettings,
  storeAbbrev: string,
  storeId: string,
  sql: Sql | null,
  checkId: string | null,
): Promise<PublicationOutcome> {
  const publicationId = sql
    ? await upsertPublication(sql, {
        sourceId: pilotSourceId,
        storeId,
        externalId: publication.codPromo,
        slug: publicationSlug(publication),
        title: publication.title ?? `Promotion ${publication.codPromo}`,
        sourceUrl: publication.digitalGridUrl,
        validFrom: publication.startDate,
        validTo: publication.endDate,
      })
    : `dry-${storeAbbrev}-${publication.codPromo}`;
  if (sql && checkId) {
    await recordPublicationRun(sql, {
      checkId,
      publicationId,
      status: "running",
      pagesRead: 0,
      itemCount: 0,
      rejectedCount: 0,
      errorSummary: null,
    });
  }

  const endpoint = buildDigitalGridUrl(settings.baseUrl, {
    abbrev: storeAbbrev,
    codPromo: publication.codPromo,
    page: 0,
    rows: settings.pageSize,
  });
  await adapter.assertPublicPathAllowed(endpoint);
  const result = await adapter.getPublicationOffers({
    abbrev: storeAbbrev,
    codPromo: publication.codPromo,
    rows: settings.pageSize,
    maxPages: 100,
  });
  const offers: OfferRecord[] = [];
  const errors = result.invalidItems.map((invalid) => {
    const issue = invalid.error.issues[0];
    const path = issue?.path.join(".") || "item";
    return `Invalid item on page ${invalid.page + 1}, index ${invalid.index + 1}: ${path}: ${issue?.message ?? "validation failed"}`;
  });
  for (const item of result.items) {
    try {
      offers.push(
        mapPilotOffer(item, {
          publicationId,
          storeAbbrev,
          storeId,
          fallbackValidFrom: publication.startDate,
          fallbackValidTo: publication.endDate,
        }),
      );
    } catch (error) {
      errors.push(`Offer ${item.code}: ${errorMessage(error)}`);
    }
  }
  const rejected = errors.length;
  let inserted = 0;
  let seen = 0;
  if (sql) {
    for (const offer of offers) {
      const outcome = await recordOffer(sql, offer);
      if (outcome === "inserted") inserted += 1;
      else seen += 1;
    }
  }
  if (sql && checkId) {
    await recordPublicationRun(sql, {
      checkId,
      publicationId,
      status: rejected > 0 ? "partial" : "ok",
      pagesRead: result.pageCount,
      itemCount: result.itemFound,
      rejectedCount: rejected,
      errorSummary: errors.length > 0 ? errors.slice(0, 20).join("\n") : null,
    });
  }
  return { offers, inserted, seen, rejected, ignored: result.ignoredItemCount, errors };
}

async function runLive(options: ScanOptions): Promise<ScanSummary> {
  const settings = pilotChainSettings(options.env);
  const sql = options.dryRun
    ? null
    : postgres(databaseUrlFromEnvironment(options.env), { max: 1, prepare: false });
  const errors: string[] = [];
  let checkId: string | null = null;
  let inserted = 0;
  let seen = 0;
  let rejected = 0;
  let ignored = 0;
  let publicationCount = 0;
  let storeCount = 0;
  const allOffers: OfferRecord[] = [];

  try {
    if (sql) {
      await migrateDatabase(sql);
      await ensureSource(sql, pilotSourceId);
      await setSourceEnabled(sql, pilotSourceId, true);
      checkId = await startSourceCheck(sql, pilotSourceId);
    }
    const adapter = new PilotChainAdapter({
      baseUrl: settings.baseUrl,
      minIntervalMs: settings.requestIntervalMs,
      maxRetries: 2,
    });
    await adapter.assertPublicPathAllowed("/services/istituzionale35/all-stores.json");
    const allStores = await adapter.listStores();
    const byAbbrev = new Map(allStores.map((store) => [store.abbrev, store]));

    for (const abbrev of settings.storeAbbrevs) {
      const store = byAbbrev.get(abbrev);
      if (!store || store.closed) {
        errors.push(`Store is missing or closed: ${abbrev}`);
        continue;
      }
      try {
        const storeId = sql
          ? await upsertStore(sql, {
              sourceId: pilotSourceId,
              externalId: store.abbrev,
              name: store.name,
              description: store.description,
              city: store.city,
              province: store.province,
              cap: store.zipCode,
              lat: store.lat,
              lon: store.lon,
              isClosed: store.closed,
            })
          : `dry-${store.abbrev}`;
        const publicationsUrl = new URL(
          `/it-it/promozioni/volantini.${store.abbrev.toLowerCase()}.html`,
          settings.baseUrl,
        );
        await adapter.assertPublicPathAllowed(publicationsUrl);
        const allPublications = await adapter.listPublications(store.abbrev);
        const requestedIds = new Set(settings.promotionIds);
        const publications = requestedIds.size === 0
          ? allPublications
          : allPublications.filter((publication) => requestedIds.has(publication.codPromo));
        if (requestedIds.size > 0) {
          const foundIds = new Set(publications.map((publication) => publication.codPromo));
          for (const id of requestedIds) {
            if (!foundIds.has(id)) errors.push(`Promotion ${id} was not found at ${store.abbrev}`);
          }
        }
        storeCount += 1;
        for (const publication of publications) {
          publicationCount += 1;
          try {
            const outcome = await processPublication(
              adapter,
              publication,
              settings,
              store.abbrev,
              storeId,
              sql,
              checkId,
            );
            allOffers.push(...outcome.offers);
            inserted += outcome.inserted;
            seen += outcome.seen;
            rejected += outcome.rejected;
            ignored += outcome.ignored;
            errors.push(...outcome.errors);
          } catch (error) {
            errors.push(`Publication ${publication.codPromo} at ${store.abbrev}: ${errorMessage(error)}`);
          }
        }
      } catch (error) {
        errors.push(`Store ${abbrev}: ${errorMessage(error)}`);
      }
    }

    const status = errors.length > 0 || rejected > 0 ? "partial" : "ok";
    if (sql && checkId) {
      await finishSourceCheck(
        sql,
        checkId,
        status,
        { publications: publicationCount, offers: allOffers.length, rejected },
        errors.length > 0 ? errors.slice(0, 20).join("\n") : null,
      );
    }
    return {
      source: pilotSourceId,
      mode: options.dryRun ? "live-dry-run" : "live-persist",
      stores: storeCount,
      publications: publicationCount,
      offers: allOffers.length,
      inserted,
      seen,
      rejected,
      ignored,
      unitPriced: allOffers.filter((offer) => offer.effectiveUnitPrice !== null).length,
      productQuery: options.productFilter ?? null,
      productMatches: filterOffers(allOffers, options.productFilter ?? null).length,
      errors,
      sampleOffers: displayedOffers(allOffers, options.productFilter ?? null),
    };
  } catch (error) {
    if (sql && checkId) {
      await finishSourceCheck(
        sql,
        checkId,
        "failed",
        { publications: publicationCount, offers: allOffers.length, rejected },
        errorMessage(error),
      );
    }
    throw error;
  } finally {
    await sql?.end();
  }
}

export async function runScan(options: ScanOptions): Promise<ScanSummary> {
  if (options.fixture) {
    if (!options.dryRun) throw new Error("Fixture mode is allowed only with --dry");
    return runFixture(options.productFilter ?? null);
  }
  return runLive(options);
}
