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
  listSourceConfigs,
  startSourceCheck,
  type OfferRecord,
} from "./db/repository.js";
import type { ScanLocation } from "./store-selection.js";
import { databaseUrlFromEnvironment, migrateDatabase } from "./db/migrate.js";
import { isSourceScanEnabled } from "./config.js";
import { scanHealth, type ScanHealth } from "./scan-health.js";
import { scanSource, type SourceScanResult, type SourceTimings } from "./source-scan.js";
import {
  getSourceDefinition,
  listSourceDefinitions,
  type RegisteredSource,
} from "./sources/registry.js";

export interface ScanOptions {
  dryRun: boolean;
  fixture: boolean;
  productFilter?: string | null;
  sourceId?: string | null;
  env?: NodeJS.ProcessEnv;
  /** Internal override used by integration tests; the CLI never sets this. */
  sourceDefinitions?: readonly RegisteredSource[];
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
  sources: SourceScanResult[];
}

function zeroSourceTimings(): SourceTimings {
  return { sourceFetchMs: 0, offerMappingMs: 0, offerPersistenceMs: 0 };
}

function elapsedMs(startedAt: number): number {
  return Math.max(0, Math.round(performance.now() - startedAt));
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

async function runFixture(
  productFilter: string | null,
  sourceFilter: string | null,
): Promise<ScanSummary> {
  if (sourceFilter) getSourceDefinition(sourceFilter);
  const definitions = listSourceDefinitions().filter((definition) =>
    definition.runFixture !== undefined
    && (sourceFilter === null || definition.sourceId === sourceFilter),
  );
  if (definitions.length === 0) {
    throw new Error(
      sourceFilter
        ? `Source ${sourceFilter} has no offline fixture`
        : "No fixture-capable registered source is available",
    );
  }

  const sourceResults: SourceScanResult[] = [];
  const allOffers: OfferRecord[] = [];
  let stores = 0;
  let publications = 0;
  let rejected = 0;
  let ignored = 0;

  for (const definition of definitions) {
    if (!definition.runFixture) continue;
    const fixture = await definition.runFixture();
    allOffers.push(...fixture.offers);
    stores += fixture.stores;
    publications += fixture.publications;
    rejected += fixture.rejected;
    ignored += fixture.ignored;
    const sourceErrors: string[] = [];
    sourceResults.push({
      sourceId: definition.sourceId,
      status: "scanned",
      stores: fixture.stores,
      publications: fixture.publications,
      offers: fixture.offers.length,
      inserted: 0,
      seen: 0,
      rejected: fixture.rejected,
      ignored: fixture.ignored,
      unitPriced: fixture.offers.filter((offer) => offer.effectiveUnitPrice !== null).length,
      unchangedPublications: 0,
      timings: zeroSourceTimings(),
      health: scanHealth({ fatalReasons: [], errors: sourceErrors, rejected: fixture.rejected }),
      fatalReasons: [],
      errors: sourceErrors,
    });
  }
  const errors: string[] = [];
  const fatalReasons: string[] = [];
  return {
    source: sourceResults.map((result) => result.sourceId).join(","),
    mode: "fixture-dry-run",
    stores,
    publications,
    offers: allOffers.length,
    inserted: 0,
    seen: 0,
    rejected,
    ignored,
    unitPriced: allOffers.filter((offer) => offer.effectiveUnitPrice !== null).length,
    productQuery: productFilter,
    productMatches: filterOffers(allOffers, productFilter).length,
    watches: 0,
    matches: 0,
    alerts: 0,
    digestCreated: false,
    messagesSent: 0,
    messagesPending: 0,
    unchangedPublications: 0,
    timings: {
      ...zeroSourceTimings(),
      matchingMs: 0,
      deliveryMs: 0,
    },
    health: scanHealth({ fatalReasons, errors, rejected }),
    fatalReasons,
    errors,
    sampleOffers: displayedOffers(allOffers, productFilter),
    sources: sourceResults,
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

async function recordFailedSourceSetup(
  sql: Sql | null,
  sourceId: string,
  message: string,
): Promise<string | null> {
  if (!sql) return null;
  try {
    const checkId = await startSourceCheck(sql, sourceId);
    await finishSourceCheck(
      sql,
      checkId,
      "failed",
      { publications: 0, offers: 0, rejected: 0 },
      message,
    );
    return checkId;
  } catch {
    return null;
  }
}

async function runLive(options: ScanOptions): Promise<ScanSummary> {
  const env = options.env ?? process.env;
  if (!options.dryRun && !ownerTelegramIdFromEnvironment(env)) {
    throw new Error("OWNER_TELEGRAM_ID is required for persistent scans");
  }
  const allDefinitions = options.sourceDefinitions ?? listSourceDefinitions();
  if (options.sourceId) {
    const registered = allDefinitions.some((definition) => definition.sourceId === options.sourceId);
    if (!registered) getSourceDefinition(options.sourceId);
  }
  const selectedDefinitions = options.sourceId
    ? allDefinitions.filter((definition) => definition.sourceId === options.sourceId)
    : allDefinitions;
  const sql = options.dryRun
    ? null
    : postgres(databaseUrlFromEnvironment(env), { max: 1, prepare: false });
  // A live dry run still reads the reviewed hosts and watch locations from the
  // database; only writes are skipped.
  const readSql = sql ?? postgres(databaseUrlFromEnvironment(env), { max: 1, prepare: false });
  const errors: string[] = [];
  const fatalReasons: string[] = [];
  const recordFailure = (message: string): void => {
    errors.push(message);
    fatalReasons.push(message);
  };
  const sourceResults: SourceScanResult[] = [];
  const checkIds: string[] = [];
  const allOffers: OfferRecord[] = [];
  let watches = 0;
  let matches = 0;
  let alerts = 0;
  let digestCreated = false;
  let messagesSent = 0;
  let messagesPending = 0;
  let matchingMs = 0;
  let deliveryMs = 0;

  try {
    if (sql) {
      await migrateDatabase(sql);
      for (const definition of selectedDefinitions) {
        await ensureSource(sql, definition.sourceId);
      }
    }
    const configuredSources = await listSourceConfigs(readSql);
    const bootstrapById = new Map(configuredSources.map((row) => [row.sourceId, row]));
    const activeDefinitions: Array<{
      definition: (typeof selectedDefinitions)[number];
      bootstrap: (typeof configuredSources)[number] | null;
    }> = [];
    for (const definition of selectedDefinitions) {
      const bootstrap = bootstrapById.get(definition.sourceId) ?? null;
      if (!isSourceScanEnabled(env, bootstrap, definition.envPrefix)) continue;
      activeDefinitions.push({ definition, bootstrap });
    }
    const locations = activeDefinitions.length > 0 ? await loadScanLocations(readSql) : [];

    for (const entry of activeDefinitions) {
      const sourceId = entry.definition.sourceId;
      try {
        const adapter = entry.definition.createAdapter(env, entry.bootstrap, {
          allowEnvBaseUrl: options.dryRun || !entry.bootstrap,
        });
        const execution = await scanSource({ adapter, sourceId, locations, sql });
        sourceResults.push(execution.result);
        allOffers.push(...execution.offers);
        errors.push(...execution.result.errors);
        if (execution.checkId) checkIds.push(execution.checkId);
      } catch (error) {
        const message = errorMessage(error);
        const checkId = await recordFailedSourceSetup(sql, sourceId, message);
        if (checkId) checkIds.push(checkId);
        errors.push(message);
        sourceResults.push({
          sourceId,
          status: "failed",
          stores: 0,
          publications: 0,
          offers: 0,
          inserted: 0,
          seen: 0,
          rejected: 0,
          ignored: 0,
          unitPriced: 0,
          unchangedPublications: 0,
          timings: zeroSourceTimings(),
          health: "failed",
          fatalReasons: [`Source ${sourceId} could not be configured`],
          errors: [message],
        });
      }
    }

    const activeSourceCount = activeDefinitions.length;
    const successfulSourceCount = sourceResults.filter((result) => result.status === "scanned").length;
    const failedCollection = activeSourceCount === 0 || successfulSourceCount === 0;

    if (activeSourceCount === 0) {
      recordFailure("No enabled sources to scan");
    } else if (failedCollection) {
      recordFailure("No source, store, or publication was scanned successfully");
    }

    if (sql) {
      const ownerTelegramId = ownerTelegramIdFromEnvironment(env);
      const owner = ownerTelegramId ? await profileByTelegramId(sql, ownerTelegramId) : null;
      if (!owner) {
        recordFailure("Owner profile not found; run /start in the configured Telegram bot");
      } else {
        // A failed collection must not turn older offers into fresh alerts.
        // Pending deliveries are still retried below.
        if (!failedCollection) {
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
              sourceCheckIds: checkIds,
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
          const delivery = await retryOwnerDeliveries(sql, env);
          messagesSent = delivery?.sent ?? 0;
          messagesPending = delivery?.pending ?? 0;
        } catch {
          recordFailure("Telegram delivery retry failed; pending deliveries were retained");
        } finally {
          deliveryMs += elapsedMs(deliveryStartedAt);
        }
      }
    }

    const timings: ScanTimings = {
      sourceFetchMs: sourceResults.reduce((total, result) => total + result.timings.sourceFetchMs, 0),
      offerMappingMs: sourceResults.reduce((total, result) => total + result.timings.offerMappingMs, 0),
      offerPersistenceMs: sourceResults.reduce((total, result) => total + result.timings.offerPersistenceMs, 0),
      matchingMs,
      deliveryMs,
    };
    const rejected = sourceResults.reduce((total, result) => total + result.rejected, 0);
    return {
      source: sourceResults.map((result) => result.sourceId).join(","),
      mode: options.dryRun ? "live-dry-run" : "live-persist",
      stores: sourceResults.reduce((total, result) => total + result.stores, 0),
      publications: sourceResults.reduce((total, result) => total + result.publications, 0),
      offers: sourceResults.reduce((total, result) => total + result.offers, 0),
      inserted: sourceResults.reduce((total, result) => total + result.inserted, 0),
      seen: sourceResults.reduce((total, result) => total + result.seen, 0),
      rejected,
      ignored: sourceResults.reduce((total, result) => total + result.ignored, 0),
      unitPriced: allOffers.filter((offer) => offer.effectiveUnitPrice !== null).length,
      productQuery: options.productFilter ?? null,
      productMatches: filterOffers(allOffers, options.productFilter ?? null).length,
      watches,
      matches,
      alerts,
      digestCreated,
      messagesSent,
      messagesPending,
      unchangedPublications: sourceResults.reduce(
        (total, result) => total + result.unchangedPublications,
        0,
      ),
      timings,
      health: scanHealth({ fatalReasons, errors, rejected }),
      fatalReasons,
      errors,
      sampleOffers: displayedOffers(allOffers, options.productFilter ?? null),
      sources: sourceResults,
    };
  } catch (error) {
    if (sql) {
      try {
        await retryOwnerDeliveries(sql, env);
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
    return runFixture(options.productFilter ?? null, options.sourceId ?? null);
  }
  return runLive(options);
}
