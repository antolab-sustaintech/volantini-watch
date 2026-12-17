import {
  combinedContentHash,
  type StoredContentPage,
  type StoredPublicationContent,
} from "../../publication-content.js";
import type { ConditionalOfferPage } from "./adapter.js";
import type {
  DigitalGridItem,
  OfferItemError,
  ParsedOfferPage,
} from "./schemas.js";

export const STRUCTURED_JSON_PARSER_VERSION = "structured-json-structured-v1";
export const WHOLE_PUBLICATION_ROWS = 2000;
const DEFAULT_MAX_PAGES = 100;
const MAX_SNAPSHOT_ATTEMPTS = 3;

class InconsistentPublicationSnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InconsistentPublicationSnapshotError";
  }
}

export interface SnapshotInvalidItem {
  page: number;
  index: number;
  error: OfferItemError["error"];
}

export interface StructuredJsonPublicationSnapshot {
  itemFound: number;
  items: DigitalGridItem[];
  invalidItems: SnapshotInvalidItem[];
  ignoredItemCount: number;
  pageCount: number;
  contentHash: string;
  pages: StoredContentPage[];
}

export interface PageFetchRequest {
  page: number;
  etag: string | null;
  lastModified: string | null;
  /** Overrides the scanner's normal page size when fetching a whole publication. */
  rows?: number;
}

export type PageFetcher = (request: PageFetchRequest) => Promise<ConditionalOfferPage>;

export type StructuredJsonPublicationContentResult =
  | { unchanged: true; content: StoredPublicationContent }
  | { unchanged: false; snapshot: StructuredJsonPublicationSnapshot };

function invalidItemsForPage(page: number, parsed: ParsedOfferPage): SnapshotInvalidItem[] {
  return parsed.invalidItems.map((invalid) => ({
    page,
    index: invalid.index,
    error: invalid.error,
  }));
}

function snapshotFromPages(
  pages: readonly {
    notModified: false;
    page: ParsedOfferPage;
    contentHash: string;
    etag: string | null;
    lastModified: string | null;
  }[],
  parserVersion: string,
): StructuredJsonPublicationSnapshot | null {
  if (pages.length === 0) return null;
  const itemFound = pages[0]?.page.itemFound;
  if (itemFound === undefined) return null;
  const items: DigitalGridItem[] = [];
  const invalidItems: SnapshotInvalidItem[] = [];
  const storedPages: StoredContentPage[] = [];
  let received = 0;
  let ignored = 0;
  for (const [index, result] of pages.entries()) {
    if (result.page.itemFound !== itemFound) return null;
    if (index > 0 && received < itemFound && result.page.rawItemCount === 0) return null;
    received += result.page.rawItemCount;
    ignored += result.page.ignoredItemCount;
    items.push(...result.page.items);
    invalidItems.push(...invalidItemsForPage(index, result.page));
    storedPages.push({
      contentHash: result.contentHash,
      etag: result.etag,
      lastModified: result.lastModified,
    });
  }
  if (received < itemFound) return null;
  return {
    itemFound,
    items,
    invalidItems,
    ignoredItemCount: ignored,
    pageCount: pages.length,
    contentHash: combinedContentHash(parserVersion, storedPages.map((page) => page.contentHash)),
    pages: storedPages,
  };
}

async function fetchAllPages(
  fetchPage: PageFetcher,
  parserVersion: string,
  maxPages: number,
): Promise<StructuredJsonPublicationSnapshot> {
  const pages: Extract<ConditionalOfferPage, { notModified: false }>[] = [];
  let itemFound: number | null = null;
  let received = 0;
  let pageNumber = 0;
  while (itemFound === null || received < itemFound) {
    if (pageNumber >= maxPages) {
      throw new Error(`structured-json pagination needs more than the configured ${maxPages} pages`);
    }
    const result = await fetchPage({ page: pageNumber, etag: null, lastModified: null });
    if (result.notModified) {
      throw new Error("structured-json returned an unexpected 304 response without validators");
    }
    if (itemFound === null) {
      itemFound = result.page.itemFound;
    } else if (result.page.itemFound !== itemFound) {
      throw new InconsistentPublicationSnapshotError(
        "structured-json item_found changed during pagination",
      );
    }
    if (received < itemFound && result.page.rawItemCount === 0) {
      throw new InconsistentPublicationSnapshotError(
        `structured-json returned an empty page after ${received}/${itemFound} items`,
      );
    }
    received += result.page.rawItemCount;
    pages.push(result);
    pageNumber += 1;
  }
  const snapshot = snapshotFromPages(pages, parserVersion);
  if (!snapshot) throw new Error("structured-json pagination returned incomplete content");
  return snapshot;
}

async function fetchSingleResponseSnapshot(
  fetchPage: PageFetcher,
  parserVersion: string,
): Promise<StructuredJsonPublicationSnapshot | null> {
  const result = await fetchPage({
    page: 0,
    etag: null,
    lastModified: null,
    rows: WHOLE_PUBLICATION_ROWS,
  });
  if (result.notModified) {
    throw new Error("structured-json returned an unexpected 304 response without validators");
  }
  // One response is an internally consistent source snapshot. Fall back to
  // guarded pagination if the source caps rows or the publication is larger.
  if (result.page.rawItemCount !== result.page.itemFound) return null;
  return snapshotFromPages([result], parserVersion);
}

async function fetchStablePaginatedSnapshot(
  fetchPage: PageFetcher,
  parserVersion: string,
  maxPages: number,
): Promise<StructuredJsonPublicationSnapshot> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_SNAPSHOT_ATTEMPTS; attempt += 1) {
    try {
      return await fetchAllPages(fetchPage, parserVersion, maxPages);
    } catch (error) {
      lastError = error;
      if (
        !(error instanceof InconsistentPublicationSnapshotError)
        || attempt === MAX_SNAPSHOT_ATTEMPTS
      ) {
        throw error;
      }
    }
  }
  throw lastError;
}

async function fetchStableSnapshot(
  fetchPage: PageFetcher,
  parserVersion: string,
  maxPages: number,
): Promise<StructuredJsonPublicationSnapshot> {
  const singleResponse = await fetchSingleResponseSnapshot(fetchPage, parserVersion);
  if (singleResponse) return singleResponse;
  return fetchStablePaginatedSnapshot(fetchPage, parserVersion, maxPages);
}

/**
 * Fetch validated content with conditional requests. If every stored page is
 * unchanged, no page payload is parsed into offers. A partial validator hit or
 * incomplete response falls back to a clean full pagination.
 */
export async function fetchPublicationContent(
  fetchPage: PageFetcher,
  existing: StoredPublicationContent | null,
  parserVersion: string = STRUCTURED_JSON_PARSER_VERSION,
  maxPages: number = DEFAULT_MAX_PAGES,
): Promise<StructuredJsonPublicationContentResult> {
  if (existing && existing.parserVersion === parserVersion && existing.pages.length > 0) {
    const responses: ConditionalOfferPage[] = [];
    const singlePageCache = existing.pages.length === 1;
    for (const [pageNumber, stored] of existing.pages.entries()) {
      responses.push(
        await fetchPage({
          page: pageNumber,
          etag: stored.etag,
          lastModified: stored.lastModified,
          ...(singlePageCache ? { rows: WHOLE_PUBLICATION_ROWS } : {}),
        }),
      );
    }
    if (responses.every((response) => response.notModified)) {
      return { unchanged: true, content: existing };
    }
    if (responses.every((response) => !response.notModified)) {
      const snapshot = snapshotFromPages(
        responses as Extract<ConditionalOfferPage, { notModified: false }>[],
        parserVersion,
      );
      if (snapshot) {
        if (snapshot.contentHash === existing.contentHash) {
          return { unchanged: true, content: existing };
        }
        return { unchanged: false, snapshot };
      }
    }
  }
  return {
    unchanged: false,
    snapshot: await fetchStableSnapshot(fetchPage, parserVersion, maxPages),
  };
}
