import { readFile } from "node:fs/promises";
import postgres, { type Sql } from "postgres";
import {
  countPendingDeliveries,
  createDailyDigest,
  matchOwnerWatches,
  profileByTelegramId,
  sendPendingDigests,
} from "@volantini-watch/db";
import { createTelegramClient, romeCalendarDate } from "@volantini-watch/shared";
import {
  ensureSource,
  finishSourceCheck,
  markPublicationContentVerified,
  persistChangedPublication,
  readPublicationContent,
  readSourceConfig,
  recordOffers,
  recordPublicationRun,
  startSourceCheck,
  touchPublicationOffers,
  upsertPublication,
  upsertStore,
  type OfferRecord,
} from "./db/repository.js";
import { selectStoresToScan, type ScanLocation } from "./store-selection.js";
import { databaseUrlFromEnvironment, migrateDatabase } from "./db/migrate.js";
import { fixtureDirectory } from "./repo-root.js";
import { mapPilotOffer } from "./offer-mapper.js";
import { pilotChainSettings, pilotSourceId, type PilotChainSettings } from "./config.js";
import {
  fetchPublicationContent,
  PILOT_PARSER_VERSION,
  storedContentFromSnapshot,
  type PublicationSnapshot,
} from "./publication-content.js";
import { scanHealth, type ScanHealth } from "./scan-health.js";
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

export interface ScanTimings {
  sourceFetchMs: number;
  offerMappingMs: number;
  offerPersistenceMs: number;
  matchingMs: number;
  deliveryMs: number;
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
  watches: number;
  matches: number;
  alerts: number;
  digestCreated: boolean;
  messagesSent: number;
  messagesPending: number;
  unchangedPublications: number;
  timings: ScanTimings;
  health: ScanHealth;
  fatalReasons: string[];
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
  unchanged: boolean;
  sourceFetchMs: number;
  offerMappingMs: number;
  offerPersistenceMs: number;
}

interface PublicationFailureState {
  pagesRead: number;
  itemCount: number;
  rejectedCount: number;
}

function elapsedMs(startedAt: number): number {
  return Math.max(0, Math.round(performance.now() - startedAt));
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function summarizedErrors(errors: readonly string[], limit = 20): string | null {
  if (errors.length === 0) return null;
  const shown = errors.slice(0, limit).join("\n");
  const omitted = errors.length - limit;
  return omitted > 0 ? `${shown}\n... ${omitted} additional errors omitted` : shown;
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
    watches: 0,
    matches: 0,
    alerts: 0,
    digestCreated: false,
    messagesSent: 0,
    messagesPending: 0,
    unchangedPublications: 0,
    timings: {
      sourceFetchMs: 0,
      offerMappingMs: 0,
      offerPersistenceMs: 0,
      matchingMs: 0,
      deliveryMs: 0,
    },
    health: scanHealth({ fatalReasons: [], errors: [], rejected: page.invalidItems.length }),
    fatalReasons: [],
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

  const failureState: PublicationFailureState = {
    pagesRead: 0,
    itemCount: 0,
    rejectedCount: 0,
  };
  try {
    return await collectAndPersistPublication(
      adapter,
      publication,
      settings,
      storeAbbrev,
      storeId,
      sql,
      checkId,
      publicationId,
      failureState,
    );
  } catch (error) {
    if (sql && checkId) {
      try {
        await recordPublicationRun(sql, {
          checkId,
          publicationId,
          status: "failed",
          pagesRead: failureState.pagesRead,
          itemCount: failureState.itemCount,
          rejectedCount: failureState.rejectedCount,
          errorSummary: errorMessage(error),
        });
      } catch {
        // Preserve the publication failure; the run remains marked "running".
      }
    }
    throw error;
  }
}

async function collectAndPersistPublication(
  adapter: PilotChainAdapter,
  publication: PilotPublication,
  settings: PilotChainSettings,
  storeAbbrev: string,
  storeId: string,
  sql: Sql | null,
  checkId: string | null,
  publicationId: string,
  failureState: PublicationFailureState,
): Promise<PublicationOutcome> {
  let sourceFetchMs = 0;
  let offerPersistenceMs = 0;
  const endpoint = buildDigitalGridUrl(settings.baseUrl, {
    abbrev: storeAbbrev,
    codPromo: publication.codPromo,
    page: 0,
    rows: settings.pageSize,
  });
  await adapter.assertPublicPathAllowed(endpoint);
  let snapshot: PublicationSnapshot;
  if (sql) {
    const fetchStartedAt = performance.now();
    const existing = await readPublicationContent(sql, publicationId);
    const fetched = await fetchPublicationContent(
      ({ page, etag, lastModified, rows }) =>
        adapter.getOfferPageContent(
          {
            abbrev: storeAbbrev,
            codPromo: publication.codPromo,
            page,
            rows: rows ?? settings.pageSize,
          },
          { etag, lastModified },
        ),
      existing,
      PILOT_PARSER_VERSION,
      100,
    );
    sourceFetchMs += elapsedMs(fetchStartedAt);
    if (fetched.unchanged) {
      failureState.pagesRead = fetched.content.pageCount;
      failureState.itemCount = fetched.content.itemFound;
      failureState.rejectedCount = fetched.content.rejectedCount;
      const persistStartedAt = performance.now();
      await touchPublicationOffers(sql, publicationId);
      await markPublicationContentVerified(sql, publicationId);
      const errors = fetched.content.rejectedCount > 0
        ? [`Unchanged publication retains ${fetched.content.rejectedCount} previously rejected items`]
        : [];
      if (checkId) {
        await recordPublicationRun(sql, {
          checkId,
          publicationId,
          status: fetched.content.rejectedCount > 0 ? "partial" : "ok",
          pagesRead: fetched.content.pageCount,
          itemCount: fetched.content.itemFound,
          rejectedCount: fetched.content.rejectedCount,
          errorSummary: errors[0] ?? null,
        });
      }
      offerPersistenceMs += elapsedMs(persistStartedAt);
      return {
        offers: [],
        inserted: 0,
        seen: fetched.content.acceptedCount,
        rejected: fetched.content.rejectedCount,
        ignored: fetched.content.ignoredCount,
        errors,
        unchanged: true,
        sourceFetchMs,
        offerMappingMs: 0,
        offerPersistenceMs,
      };
    }
    snapshot = fetched.snapshot;
  } else {
    const fetchStartedAt = performance.now();
    const result = await adapter.getPublicationOffers({
      abbrev: storeAbbrev,
      codPromo: publication.codPromo,
      rows: settings.pageSize,
      maxPages: 100,
    });
    sourceFetchMs += elapsedMs(fetchStartedAt);
    snapshot = {
      itemFound: result.itemFound,
      items: result.items,
      invalidItems: result.invalidItems,
      ignoredItemCount: result.ignoredItemCount,
      pageCount: result.pageCount,
      contentHash: "",
      pages: [],
    };
  }
  const offers: OfferRecord[] = [];
  const errors = snapshot.invalidItems.map((invalid) => {
    const issue = invalid.error.issues[0];
    const path = issue?.path.join(".") || "item";
    return `Invalid item on page ${invalid.page + 1}, index ${invalid.index + 1}: ${path}: ${issue?.message ?? "validation failed"}`;
  });
  const mappingStartedAt = performance.now();
  for (const item of snapshot.items) {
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
  const offerMappingMs = elapsedMs(mappingStartedAt);
  const rejected = errors.length;
  failureState.pagesRead = snapshot.pageCount;
  failureState.itemCount = snapshot.itemFound;
  failureState.rejectedCount = rejected;
  let inserted = 0;
  let seen = 0;
  if (sql) {
    const persistStartedAt = performance.now();
    const content = storedContentFromSnapshot(
      publicationId,
      snapshot,
      offers.length,
      rejected,
      PILOT_PARSER_VERSION,
    );
    const status = rejected > 0 ? "partial" : "ok";
    if (checkId) {
      const persisted = await persistChangedPublication(sql, {
        publicationId,
        offers,
        run: {
          checkId,
          publicationId,
          status,
          pagesRead: snapshot.pageCount,
          itemCount: snapshot.itemFound,
          rejectedCount: rejected,
          errorSummary: summarizedErrors(errors),
        },
        content,
      });
      inserted = persisted.inserted;
      seen = persisted.seen;
    } else {
      const persisted = await recordOffers(sql, offers);
      inserted = persisted.inserted;
      seen = persisted.seen;
    }
    offerPersistenceMs += elapsedMs(persistStartedAt);
  }
  return {
    offers,
    inserted,
    seen,
    rejected,
    ignored: snapshot.ignoredItemCount,
    errors,
    unchanged: false,
    sourceFetchMs,
    offerMappingMs,
    offerPersistenceMs,
  };
}

function ownerTelegramIdFromEnvironment(env: NodeJS.ProcessEnv | undefined): string | null {
  return env?.OWNER_TELEGRAM_ID?.trim() || process.env.OWNER_TELEGRAM_ID?.trim() || null;
}

async function retryOwnerDeliveries(
  sql: Sql,
  env: NodeJS.ProcessEnv | undefined,
): Promise<{ sent: number; pending: number } | null> {
  const ownerTelegramId = ownerTelegramIdFromEnvironment(env);
  const owner = ownerTelegramId ? await profileByTelegramId(sql, ownerTelegramId) : null;
  if (!owner) return null;
  const token = env?.TELEGRAM_BOT_TOKEN?.trim() || process.env.TELEGRAM_BOT_TOKEN?.trim();
  const sent = token
    ? (await sendPendingDigests(sql, owner.id, createTelegramClient({ token }))).sent
    : 0;
  return { sent, pending: await countPendingDeliveries(sql, owner.id) };
}

/**
 * Geographic scope of every active watch, used to choose the stores a single
 * central scan should fetch.
 *
 * The scanner is one scheduled job for all users: it fetches each store's
 * publications once per run and persists shared commercial facts. Coverage is
 * therefore the union of all users' watches, never a fetch per user. Private
 * data only influences *which public stores* are fetched; it is never sent to
 * the source.
 */
async function loadScanLocations(sql: Sql): Promise<ScanLocation[]> {
  const rows = await sql<{
    cap: string | null;
    radius_km: string;
    location_mode: string;
    custom_radius_km: string | null;
  }[]>`
    select p.cap, p.radius_km, w.location_mode, w.custom_radius_km
    from watch_items w
    join profiles p on p.id = w.user_id
    where w.status = 'active'
  `;
  if (rows.length === 0) return [];
  const caps = [...new Set(rows.map((row) => row.cap).filter((cap): cap is string => cap !== null))];
  const centroids = caps.length === 0
    ? []
    : await sql<{ cap: string; lat: number; lon: number }[]>`
        select cap, lat, lon from cap_centroids where cap in ${sql(caps)}
      `;
  const byCap = new Map(centroids.map((centroid) => [centroid.cap, centroid]));
  return rows.map((row) => {
    const centroid = row.cap === null ? undefined : byCap.get(row.cap);
    return {
      coordinates: centroid ? { latitude: centroid.lat, longitude: centroid.lon } : null,
      radiusKm:
        row.location_mode === "custom" ? Number(row.custom_radius_km) : Number(row.radius_km),
      anywhere: row.location_mode === "anywhere",
    };
  });
}

async function runLive(options: ScanOptions): Promise<ScanSummary> {
  if (!options.dryRun && !ownerTelegramIdFromEnvironment(options.env)) {
    throw new Error("OWNER_TELEGRAM_ID is required for persistent scans");
  }
  const sql = options.dryRun
    ? null
    : postgres(databaseUrlFromEnvironment(options.env), { max: 1, prepare: false });
  // A live dry run still reads the reviewed host and watch locations from the
  // database; only writes are skipped.
  const readSql = sql ?? postgres(databaseUrlFromEnvironment(options.env), { max: 1, prepare: false });
  const errors: string[] = [];
  const fatalReasons: string[] = [];
  const recordFailure = (message: string): void => {
    errors.push(message);
    fatalReasons.push(message);
  };
  let checkId: string | null = null;
  let inserted = 0;
  let seen = 0;
  let rejected = 0;
  let ignored = 0;
  let publicationCount = 0;
  let successfulPublicationCount = 0;
  let unchangedPublications = 0;
  let observedOffers = 0;
  let storeCount = 0;
  let watches = 0;
  let matches = 0;
  let alerts = 0;
  let digestCreated = false;
  let messagesSent = 0;
  let messagesPending = 0;
  let sourceFetchMs = 0;
  let offerMappingMs = 0;
  let offerPersistenceMs = 0;
  let matchingMs = 0;
  let deliveryMs = 0;
  const allOffers: OfferRecord[] = [];

  try {
    if (sql) {
      await migrateDatabase(sql);
      await ensureSource(sql, pilotSourceId);
    }
    const sourceConfig = await readSourceConfig(readSql, pilotSourceId);
    // Source enablement and prohibitions are human controls. A scan must never
    // re-enable its own source, otherwise the database kill switch is meaningless.
    const settings = pilotChainSettings(options.env, sourceConfig);
    const adapter = new PilotChainAdapter({
      baseUrl: settings.baseUrl,
      minIntervalMs: settings.requestIntervalMs,
      maxRetries: 2,
    });
    if (sql) checkId = await startSourceCheck(sql, pilotSourceId);
    await adapter.assertPublicPathAllowed("/services/istituzionale35/all-stores.json");
    const allStores = await adapter.listStores();
    const byAbbrev = new Map(allStores.map((store) => [store.abbrev, store]));
    const requestedAbbrevs = settings.storeAbbrevs;
    const scanAbbrevs = requestedAbbrevs.length > 0
      ? requestedAbbrevs
      : selectStoresToScan(
          allStores,
          await loadScanLocations(readSql),
        ).map((store) => store.abbrev);
    if (scanAbbrevs.length === 0) {
      recordFailure(
        "No stores selected: set the owner CAP with /cap or configure eligible stores explicitly",
      );
    }

    for (const abbrev of scanAbbrevs) {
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
            successfulPublicationCount += 1;
            if (outcome.unchanged) unchangedPublications += 1;
            observedOffers += outcome.unchanged ? outcome.seen : outcome.offers.length;
            allOffers.push(...outcome.offers);
            inserted += outcome.inserted;
            seen += outcome.seen;
            rejected += outcome.rejected;
            ignored += outcome.ignored;
            sourceFetchMs += outcome.sourceFetchMs;
            offerMappingMs += outcome.offerMappingMs;
            offerPersistenceMs += outcome.offerPersistenceMs;
            errors.push(...outcome.errors);
          } catch (error) {
            errors.push(`Publication ${publication.codPromo} at ${store.abbrev}: ${errorMessage(error)}`);
          }
        }
      } catch (error) {
        errors.push(`Store ${abbrev}: ${errorMessage(error)}`);
      }
    }

    const collectionFailed = scanAbbrevs.length === 0 ||
      storeCount === 0 ||
      (publicationCount > 0 && successfulPublicationCount === 0);
    if (collectionFailed && fatalReasons.length === 0) {
      recordFailure("No store or publication was scanned successfully");
    }
    const status = collectionFailed
      ? "failed"
      : errors.length > 0 || rejected > 0
        ? "partial"
        : "ok";
    if (sql && checkId) {
      await finishSourceCheck(
        sql,
        checkId,
        status,
        { publications: publicationCount, offers: observedOffers, rejected },
        summarizedErrors(errors),
      );
      const ownerTelegramId = ownerTelegramIdFromEnvironment(options.env);
      const owner = ownerTelegramId ? await profileByTelegramId(sql, ownerTelegramId) : null;
      if (!owner) {
        recordFailure("Owner profile not found; run /start in the configured Telegram bot");
      } else {
        // A failed collection must not turn older offers into fresh alerts.
        // Pending deliveries are still retried below.
        if (!collectionFailed) {
          const matchingStartedAt = performance.now();
          try {
            const digestDate = romeCalendarDate();
            const matching = await matchOwnerWatches(sql, owner.id, digestDate);
            watches = matching.watches;
            matches = matching.matches;
            alerts = matching.alerts;
            const digest = await createDailyDigest(sql, {
              userId: owner.id,
              digestDate,
              sourceCheckIds: [checkId],
            });
            digestCreated = digest.created;
          } catch {
            recordFailure("Matching/digest stage failed; pending deliveries were retained");
          } finally {
            matchingMs += elapsedMs(matchingStartedAt);
          }
        }
        const deliveryStartedAt = performance.now();
        try {
          const delivery = await retryOwnerDeliveries(sql, options.env);
          messagesSent = delivery?.sent ?? 0;
          messagesPending = delivery?.pending ?? 0;
        } catch {
          recordFailure("Telegram delivery retry failed; pending deliveries were retained");
        } finally {
          deliveryMs += elapsedMs(deliveryStartedAt);
        }
      }
    }
    return {
      source: pilotSourceId,
      mode: options.dryRun ? "live-dry-run" : "live-persist",
      stores: storeCount,
      publications: publicationCount,
      offers: observedOffers,
      inserted,
      seen,
      rejected,
      ignored,
      unitPriced: allOffers.filter((offer) => offer.effectiveUnitPrice !== null).length,
      productQuery: options.productFilter ?? null,
      productMatches: filterOffers(allOffers, options.productFilter ?? null).length,
      watches,
      matches,
      alerts,
      digestCreated,
      messagesSent,
      messagesPending,
      unchangedPublications,
      timings: {
        sourceFetchMs,
        offerMappingMs,
        offerPersistenceMs,
        matchingMs,
        deliveryMs,
      },
      health: scanHealth({ fatalReasons, errors, rejected }),
      fatalReasons,
      errors,
      sampleOffers: displayedOffers(allOffers, options.productFilter ?? null),
    };
  } catch (error) {
    if (sql && checkId) {
      await finishSourceCheck(
        sql,
        checkId,
        "failed",
        { publications: publicationCount, offers: observedOffers, rejected },
        errorMessage(error),
      );
    }
    if (sql) {
      try {
        await retryOwnerDeliveries(sql, options.env);
      } catch {
        // Preserve the source failure; pending outbox rows remain available for the next run.
      }
    }
    throw error;
  } finally {
    await sql?.end();
    if (readSql !== sql) await readSql.end();
  }
}

export async function runScan(options: ScanOptions): Promise<ScanSummary> {
  if (options.fixture) {
    if (!options.dryRun) throw new Error("Fixture mode is allowed only with --dry");
    return runFixture(options.productFilter ?? null);
  }
  return runLive(options);
}
