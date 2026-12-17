import type {
  CollectPublicationInput,
  PublicationCollection,
  SourceAdapter,
  SourcePublication,
  SourceStore,
} from "../contract.js";
import type { ScanLocation } from "../../store-selection.js";
import { selectStoresToScan } from "../../store-selection.js";
import { combinedContentHash } from "../../publication-content.js";
import { NuxtPayloadClient, type NuxtPayloadClientOptions } from "./client.js";
import { mapNuxtPayloadProduct } from "./mapper.js";
import { canonicalJson, sha256Canonical } from "./nuxt.js";
import { parseCategoryPage, parseOffertePage } from "./publications.js";
import { NuxtPayloadProductSchema } from "./schemas.js";
import { nuxtPayloadSourceId } from "./settings.js";
import { parseStoresPage } from "./stores.js";

export const NUXT_PAYLOAD_PARSER_VERSION = "nuxt-payload-nuxt-v1";
const STORES_PATH = "/punti-vendita";
const OFFERTE_PATH = "/offerte";
export const NUXT_PAYLOAD_REQUIRED_PATHS = [STORES_PATH, OFFERTE_PATH] as const;
const MAX_SNAPSHOT_ATTEMPTS = 3;

class InconsistentNuxtPayloadSnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InconsistentNuxtPayloadSnapshotError";
  }
}

interface CachedNuxtPayloadPage {
  pageNumber: number;
  rawProducts: unknown[];
  pageHash: string;
}

interface CachedNuxtPayloadPublication {
  pages: CachedNuxtPayloadPage[];
  total: number;
  pageCount: number;
  contentHash: string;
}

export interface NuxtPayloadAdapterOptions extends NuxtPayloadClientOptions {
  storeIds?: readonly string[];
  publicationFilters?: readonly string[];
}

function elapsedMs(startedAt: number): number {
  return Math.max(0, Math.round(performance.now() - startedAt));
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class NuxtPayloadAdapter implements SourceAdapter {
  readonly sourceId = nuxtPayloadSourceId;
  readonly requiredPaths = NUXT_PAYLOAD_REQUIRED_PATHS;
  private readonly client: NuxtPayloadClient;
  private readonly storeIds: readonly string[];
  private readonly publicationFilters: readonly string[];
  private publicationsPromise: Promise<SourcePublication[]> | null = null;
  private readonly publicationContentCache = new Map<string, Promise<CachedNuxtPayloadPublication>>();

  constructor(options: NuxtPayloadAdapterOptions) {
    this.client = new NuxtPayloadClient(options);
    this.storeIds = options.storeIds ?? [];
    this.publicationFilters = options.publicationFilters ?? [];
  }

  async assertPublicPathAllowed(path: string | URL): Promise<void> {
    if (!(await this.client.isPathAllowedByRobots(path))) {
      throw new Error(`nuxt-payload source path is disallowed by robots.txt: ${path.toString()}`);
    }
  }

  async listStores(): Promise<SourceStore[]> {
    await this.assertPublicPathAllowed(STORES_PATH);
    return parseStoresPage(await this.client.getText(STORES_PATH));
  }

  selectStores(
    stores: readonly SourceStore[],
    locations: readonly ScanLocation[],
  ): SourceStore[] {
    if (this.storeIds.length > 0) {
      const requested = new Set(this.storeIds.map((id) => id.toUpperCase()));
      return stores
        .filter((store) =>
          requested.has(store.externalId.toUpperCase()) && !store.isClosed,
        )
        .sort((left, right) => left.externalId.localeCompare(right.externalId));
    }
    const selectedIds = new Set(
      selectStoresToScan(stores, locations).map((store) => store.externalId),
    );
    return stores.filter((store) => selectedIds.has(store.externalId));
  }

  selectionErrors(stores: readonly SourceStore[]): string[] {
    if (this.storeIds.length === 0) return [];
    const byId = new Map(stores.map((store) => [store.externalId.toUpperCase(), store]));
    return this.storeIds
      .filter((id) => {
        const store = byId.get(id.toUpperCase());
        return !store || store.isClosed;
      })
      .map((id) => `Store is missing or closed: ${id}`);
  }

  private async loadPublications(): Promise<SourcePublication[]> {
    if (!this.publicationsPromise) {
      this.publicationsPromise = (async () => {
        await this.assertPublicPathAllowed(OFFERTE_PATH);
        const html = await this.client.getText(OFFERTE_PATH);
        return parseOffertePage(html, this.client.baseUrl);
      })();
    }
    return this.publicationsPromise;
  }

  async listPublications(store: SourceStore): Promise<SourcePublication[]> {
    void store;
    const publications = await this.loadPublications();
    if (this.publicationFilters.length === 0) return publications;
    const filters = new Set(this.publicationFilters);
    return publications.filter((publication) =>
      filters.has(publication.externalId)
      || (publication.slug !== null && filters.has(publication.slug)),
    );
  }

  publicationSelectionErrors(
    store: SourceStore,
    publications: readonly SourcePublication[],
  ): string[] {
    if (this.publicationFilters.length === 0) return [];
    const found = new Set<string>();
    for (const publication of publications) {
      found.add(publication.externalId);
      if (publication.slug) found.add(publication.slug);
    }
    return this.publicationFilters
      .filter((filter) => !found.has(filter))
      .map((filter) => `Publication ${filter} was not found for ${store.externalId}`);
  }

  private async loadPublicationContent(
    publication: SourcePublication,
    maxPages: number,
  ): Promise<CachedNuxtPayloadPublication> {
    const slug = publication.slug;
    if (!slug) throw new Error("NuxtPayload publication is missing a slug");
    const cached = this.publicationContentCache.get(slug);
    if (cached) {
      const result = await cached;
      if (result.pageCount > maxPages) {
        throw new Error(`nuxt-payload source pagination needs more than the configured ${maxPages} pages`);
      }
      return result;
    }
    const promise = this.fetchPublicationContent(slug, maxPages).catch((error: unknown) => {
      this.publicationContentCache.delete(slug);
      throw error;
    });
    this.publicationContentCache.set(slug, promise);
    return promise;
  }

  private async fetchPublicationContent(
    slug: string,
    maxPages: number,
  ): Promise<CachedNuxtPayloadPublication> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= MAX_SNAPSHOT_ATTEMPTS; attempt += 1) {
      try {
        return await this.fetchPublicationSnapshot(slug, maxPages);
      } catch (error) {
        lastError = error;
        if (
          !(error instanceof InconsistentNuxtPayloadSnapshotError)
          || attempt === MAX_SNAPSHOT_ATTEMPTS
        ) {
          throw error;
        }
      }
    }
    throw lastError;
  }

  private async fetchPublicationSnapshot(
    slug: string,
    maxPages: number,
  ): Promise<CachedNuxtPayloadPublication> {
    const baseCategoryUrl = new URL(
      `/categorie/${encodeURIComponent(slug)}`,
      this.client.baseUrl,
    );
    await this.assertPublicPathAllowed(baseCategoryUrl);
    const firstHtml = await this.client.getText(baseCategoryUrl);
    const first = parseCategoryPage(firstHtml, slug);
    if (first.pages > maxPages) {
      throw new Error(`nuxt-payload source pagination needs more than the configured ${maxPages} pages`);
    }
    const total = first.total;
    const pageCount = first.pages;
    const rawPages: unknown[][] = [first.products];
    for (let pageNumber = 2; pageNumber <= pageCount; pageNumber += 1) {
      const pageUrl = new URL(baseCategoryUrl);
      pageUrl.searchParams.set("page", String(pageNumber));
      await this.assertPublicPathAllowed(pageUrl);
      const html = await this.client.getText(pageUrl);
      const parsed = parseCategoryPage(html, slug);
      if (parsed.total !== total || parsed.pages !== pageCount) {
        throw new InconsistentNuxtPayloadSnapshotError(
          "nuxt-payload source pagination metadata changed",
        );
      }
      if (parsed.products.length === 0) {
        throw new InconsistentNuxtPayloadSnapshotError(
          `nuxt-payload source returned an empty page at page ${pageNumber}`,
        );
      }
      rawPages.push(parsed.products);
    }
    const received = rawPages.reduce((count, products) => count + products.length, 0);
    if (received !== total) {
      throw new InconsistentNuxtPayloadSnapshotError(
        `nuxt-payload source pagination returned ${received}/${total} products`,
      );
    }
    const pages: CachedNuxtPayloadPage[] = rawPages.map((rawProducts, index) => ({
      pageNumber: index + 1,
      rawProducts,
      pageHash: sha256Canonical({
        page: index + 1,
        products: rawProducts.map((item) => canonicalJson(item)).sort(),
      }),
    }));
    return {
      pages,
      total,
      pageCount,
      contentHash: combinedContentHash(
        NUXT_PAYLOAD_PARSER_VERSION,
        pages.map((page) => page.pageHash),
      ),
    };
  }

  async collectPublication(input: CollectPublicationInput): Promise<PublicationCollection> {
    const fetchStartedAt = performance.now();
    const cached = await this.loadPublicationContent(
      input.context.publication,
      input.maxPages,
    );
    const sourceFetchMs = elapsedMs(fetchStartedAt);
    if (
      input.existing
      && input.existing.parserVersion === NUXT_PAYLOAD_PARSER_VERSION
      && input.existing.contentHash === cached.contentHash
    ) {
      return {
        unchanged: true,
        content: input.existing,
        sourceFetchMs,
        offerMappingMs: 0,
      };
    }

    const mappingStartedAt = performance.now();
    const offers = [];
    const errors: string[] = [];
    let ignoredCount = 0;
    for (const page of cached.pages) {
      for (const [index, rawProduct] of page.rawProducts.entries()) {
        const parsed = NuxtPayloadProductSchema.safeParse(rawProduct);
        if (!parsed.success) {
          const issue = parsed.error.issues[0];
          const path = issue?.path.join(".") || "item";
          errors.push(
            `Invalid item on page ${page.pageNumber}, index ${index + 1}: ${path}: ${issue?.message ?? "validation failed"}`,
          );
          continue;
        }
        if (parsed.data.published === false) {
          ignoredCount += 1;
          continue;
        }
        try {
          offers.push(
            mapNuxtPayloadProduct(parsed.data, {
              publicationId: input.context.publicationId,
              storeId: input.context.storeId,
              storeExternalId: input.context.store.externalId,
              fallbackValidFrom: input.context.publication.validFrom,
              fallbackValidTo: input.context.publication.validTo,
            }),
          );
        } catch (error) {
          errors.push(`Offer ${parsed.data.sku}: ${errorMessage(error)}`);
        }
      }
    }
    const offerMappingMs = elapsedMs(mappingStartedAt);
    return {
      unchanged: false,
      parserVersion: NUXT_PAYLOAD_PARSER_VERSION,
      sourceFetchMs,
      offerMappingMs,
      snapshot: {
        sourceItemCount: cached.total,
        acceptedCount: offers.length,
        rejectedCount: errors.length,
        ignoredCount,
        pageCount: cached.pageCount,
        contentHash: cached.contentHash,
        pages: cached.pages.map((page) => ({
          contentHash: page.pageHash,
          etag: null,
          lastModified: null,
        })),
        offers,
        errors,
      },
    };
  }
}
