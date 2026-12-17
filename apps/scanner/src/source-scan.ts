import type { Sql } from "postgres";
import {
  finishSourceCheck,
  markPublicationContentVerified,
  persistChangedPublication,
  readPublicationContent,
  recordOffers,
  recordPublicationRun,
  startSourceCheck,
  touchPublicationOffers,
  upsertPublication,
  upsertStore,
  type OfferRecord,
} from "./db/repository.js";
import {
  storedContentFromSnapshot,
  type StoredPublicationContent,
} from "./publication-content.js";
import type { ScanHealth } from "./scan-health.js";
import { scanHealth } from "./scan-health.js";
import type {
  SourceAdapter,
  SourcePublication,
  SourceStore,
} from "./sources/contract.js";
import type { ScanLocation } from "./store-selection.js";

export interface SourceTimings {
  sourceFetchMs: number;
  offerMappingMs: number;
  offerPersistenceMs: number;
}

export interface SourceScanResult {
  sourceId: string;
  status: "scanned" | "failed";
  stores: number;
  publications: number;
  offers: number;
  inserted: number;
  seen: number;
  rejected: number;
  ignored: number;
  unitPriced: number;
  unchangedPublications: number;
  timings: SourceTimings;
  health: ScanHealth;
  fatalReasons: string[];
  errors: string[];
}

export interface SourceScanExecution {
  result: SourceScanResult;
  offers: OfferRecord[];
  checkId: string | null;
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

async function processPublication(input: {
  adapter: SourceAdapter;
  sourceId: string;
  store: SourceStore;
  storeId: string;
  publication: SourcePublication;
  sql: Sql | null;
  checkId: string | null;
}): Promise<PublicationOutcome> {
  const { adapter, sourceId, store, storeId, publication, sql, checkId } = input;
  const publicationId = sql
    ? await upsertPublication(sql, {
        sourceId,
        storeId,
        externalId: publication.externalId,
        slug: publication.slug,
        title: publication.title,
        sourceUrl: publication.sourceUrl,
        validFrom: publication.validFrom,
        validTo: publication.validTo,
      })
    : `dry-${store.externalId}-${publication.externalId}`;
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
    return await collectAndPersistPublication({
      adapter,
      sourceId,
      store,
      storeId,
      publication,
      publicationId,
      sql,
      checkId,
      failureState,
    });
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

async function collectAndPersistPublication(input: {
  adapter: SourceAdapter;
  sourceId: string;
  store: SourceStore;
  storeId: string;
  publication: SourcePublication;
  publicationId: string;
  sql: Sql | null;
  checkId: string | null;
  failureState: PublicationFailureState;
}): Promise<PublicationOutcome> {
  const {
    adapter,
    sourceId,
    store,
    storeId,
    publication,
    publicationId,
    sql,
    checkId,
    failureState,
  } = input;
  const existing: StoredPublicationContent | null = sql
    ? await readPublicationContent(sql, publicationId)
    : null;
  const collection = await adapter.collectPublication({
    context: {
      sourceId,
      store,
      storeId,
      publication,
      publicationId,
    },
    existing,
    maxPages: 100,
  });

  if (collection.unchanged) {
    const content = collection.content;
    failureState.pagesRead = content.pageCount;
    failureState.itemCount = content.sourceItemCount;
    failureState.rejectedCount = content.rejectedCount;
    const errors = content.rejectedCount > 0
      ? [`Unchanged publication retains ${content.rejectedCount} previously rejected items`]
      : [];
    let offerPersistenceMs = 0;
    if (sql) {
      const persistStartedAt = performance.now();
      await touchPublicationOffers(sql, publicationId);
      await markPublicationContentVerified(sql, publicationId);
      if (checkId) {
        await recordPublicationRun(sql, {
          checkId,
          publicationId,
          status: content.rejectedCount > 0 ? "partial" : "ok",
          pagesRead: content.pageCount,
          itemCount: content.sourceItemCount,
          rejectedCount: content.rejectedCount,
          errorSummary: errors[0] ?? null,
        });
      }
      offerPersistenceMs = elapsedMs(persistStartedAt);
    }
    return {
      offers: [],
      inserted: 0,
      seen: content.acceptedCount,
      rejected: content.rejectedCount,
      ignored: content.ignoredCount,
      errors,
      unchanged: true,
      sourceFetchMs: collection.sourceFetchMs,
      offerMappingMs: collection.offerMappingMs,
      offerPersistenceMs,
    };
  }

  const snapshot = collection.snapshot;
  failureState.pagesRead = snapshot.pageCount;
  failureState.itemCount = snapshot.sourceItemCount;
  failureState.rejectedCount = snapshot.rejectedCount;
  let inserted = 0;
  let seen = 0;
  let offerPersistenceMs = 0;
  if (sql) {
    const persistStartedAt = performance.now();
    const content = storedContentFromSnapshot(publicationId, snapshot, collection.parserVersion);
    const status = snapshot.rejectedCount > 0 ? "partial" : "ok";
    if (checkId) {
      const persisted = await persistChangedPublication(sql, {
        publicationId,
        offers: snapshot.offers,
        run: {
          checkId,
          publicationId,
          status,
          pagesRead: snapshot.pageCount,
          itemCount: snapshot.sourceItemCount,
          rejectedCount: snapshot.rejectedCount,
          errorSummary: summarizedErrors(snapshot.errors),
        },
        content,
      });
      inserted = persisted.inserted;
      seen = persisted.seen;
    } else {
      const persisted = await recordOffers(sql, snapshot.offers);
      inserted = persisted.inserted;
      seen = persisted.seen;
    }
    offerPersistenceMs = elapsedMs(persistStartedAt);
  }
  return {
    offers: snapshot.offers,
    inserted,
    seen,
    rejected: snapshot.rejectedCount,
    ignored: snapshot.ignoredCount,
    errors: snapshot.errors,
    unchanged: false,
    sourceFetchMs: collection.sourceFetchMs,
    offerMappingMs: collection.offerMappingMs,
    offerPersistenceMs,
  };
}

export async function scanSource(input: {
  adapter: SourceAdapter;
  sourceId: string;
  locations: readonly ScanLocation[];
  sql: Sql | null;
}): Promise<SourceScanExecution> {
  const { adapter, sourceId, locations, sql } = input;
  const errors: string[] = [];
  const fatalReasons: string[] = [];
  const recordFailure = (message: string): void => {
    errors.push(message);
    fatalReasons.push(message);
  };
  let checkId: string | null = null;
  let storeCount = 0;
  let publicationCount = 0;
  let successfulPublicationCount = 0;
  let unchangedPublications = 0;
  let observedOffers = 0;
  let inserted = 0;
  let seen = 0;
  let rejected = 0;
  let ignored = 0;
  let sourceFetchMs = 0;
  let offerMappingMs = 0;
  let offerPersistenceMs = 0;
  const allOffers: OfferRecord[] = [];

  try {
    if (sql) checkId = await startSourceCheck(sql, sourceId);
    const allStores = await adapter.listStores();
    const scanStores = adapter.selectStores(allStores, locations);
    const selectionErrors = adapter.selectionErrors?.(allStores, locations) ?? [];
    errors.push(...selectionErrors);
    if (scanStores.length === 0 && selectionErrors.length === 0) {
      recordFailure(
        "No stores selected: set the owner CAP with /cap or configure eligible stores explicitly",
      );
    }

    for (const store of scanStores) {
      try {
        if (store.isClosed) {
          errors.push(`Store is closed: ${store.externalId}`);
          continue;
        }
        const storeId = sql
          ? await upsertStore(sql, {
              sourceId,
              externalId: store.externalId,
              name: store.name,
              description: store.description,
              city: store.city,
              province: store.province,
              cap: store.cap,
              lat: store.lat,
              lon: store.lon,
              isClosed: store.isClosed,
            })
          : `dry-${store.externalId}`;
        const publications = await adapter.listPublications(store);
        errors.push(...(adapter.publicationSelectionErrors?.(store, publications) ?? []));
        storeCount += 1;
        for (const publication of publications) {
          publicationCount += 1;
          try {
            const outcome = await processPublication({
              adapter,
              sourceId,
              store,
              storeId,
              publication,
              sql,
              checkId,
            });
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
            errors.push(
              `Publication ${publication.externalId} at ${store.externalId}: ${errorMessage(error)}`,
            );
          }
        }
      } catch (error) {
        errors.push(`Store ${store.externalId}: ${errorMessage(error)}`);
      }
    }

    const collectionFailed = storeCount === 0
      || (publicationCount > 0 && successfulPublicationCount === 0);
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
    }
    return {
      result: {
        sourceId,
        status: collectionFailed ? "failed" : "scanned",
        stores: storeCount,
        publications: publicationCount,
        offers: observedOffers,
        inserted,
        seen,
        rejected,
        ignored,
        unitPriced: allOffers.filter((offer) => offer.effectiveUnitPrice !== null).length,
        unchangedPublications,
        timings: { sourceFetchMs, offerMappingMs, offerPersistenceMs },
        health: scanHealth({ fatalReasons, errors, rejected }),
        fatalReasons,
        errors,
      },
      offers: allOffers,
      checkId,
    };
  } catch (error) {
    const message = errorMessage(error);
    errors.push(message);
    const fatalReason = `Source ${sourceId} scan failed unexpectedly`;
    fatalReasons.push(fatalReason);
    if (sql && checkId) {
      try {
        await finishSourceCheck(
          sql,
          checkId,
          "failed",
          { publications: publicationCount, offers: observedOffers, rejected },
          message,
        );
      } catch {
        // Preserve the original source failure in the scan summary.
      }
    }
    return {
      result: {
        sourceId,
        status: "failed",
        stores: storeCount,
        publications: publicationCount,
        offers: observedOffers,
        inserted,
        seen,
        rejected,
        ignored,
        unitPriced: allOffers.filter((offer) => offer.effectiveUnitPrice !== null).length,
        unchangedPublications,
        timings: { sourceFetchMs, offerMappingMs, offerPersistenceMs },
        health: "failed",
        fatalReasons,
        errors,
      },
      offers: allOffers,
      checkId,
    };
  }
}
