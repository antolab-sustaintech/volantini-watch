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
import { EmbeddedJsonClient, type EmbeddedJsonClientOptions } from "./client.js";
import { canonicalJson, sha256Canonical } from "./hash.js";
import {
  embeddedJsonProductValidity,
  mapEmbeddedJsonProduct,
} from "./mapper.js";
import {
  parseCityStores,
  parseHomePublicationLinks,
  parseOfferPage,
  parseStoreSitemap,
  type EmbeddedPublicationLink,
} from "./parsers.js";
import { EmbeddedJsonProductSchema } from "./schemas.js";
import { embeddedJsonSourceId } from "./settings.js";

export const EMBEDDED_JSON_PARSER_VERSION = "embedded-json-v1";
const HOME_PATH = "/";
const STORE_SITEMAP_PATH = "/s/it-IT/ricerca-negozio/sitemap.xml";
export const EMBEDDED_JSON_REQUIRED_PATHS = [
  HOME_PATH,
  STORE_SITEMAP_PATH,
  "/c/store/",
] as const;

interface CachedEmbeddedPublication {
  link: EmbeddedPublicationLink;
  publication: SourcePublication;
  products: unknown[];
  pageHash: string;
  contentHash: string;
  etag: string | null;
  lastModified: string | null;
}

export interface EmbeddedJsonAdapterOptions extends EmbeddedJsonClientOptions {
  storeIds?: readonly string[];
  publicationFilters?: readonly string[];
}

function elapsedMs(startedAt: number): number {
  return Math.max(0, Math.round(performance.now() - startedAt));
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function minDate(current: string | null, next: string | null): string | null {
  if (!next) return current;
  if (!current || next < current) return next;
  return current;
}

function maxDate(current: string | null, next: string | null): string | null {
  if (!next) return current;
  if (!current || next > current) return next;
  return current;
}

export class EmbeddedJsonAdapter implements SourceAdapter {
  readonly sourceId = embeddedJsonSourceId;
  readonly requiredPaths = EMBEDDED_JSON_REQUIRED_PATHS;
  private readonly client: EmbeddedJsonClient;
  private readonly storeIds: readonly string[];
  private readonly publicationFilters: readonly string[];
  private publicationsPromise: Promise<SourcePublication[]> | null = null;
  private readonly publicationCache = new Map<string, Promise<CachedEmbeddedPublication>>();

  constructor(options: EmbeddedJsonAdapterOptions) {
    this.client = new EmbeddedJsonClient(options);
    this.storeIds = options.storeIds ?? [];
    this.publicationFilters = options.publicationFilters ?? [];
  }

  async assertPublicPathAllowed(path: string | URL): Promise<void> {
    if (!(await this.client.isPathAllowedByRobots(path))) {
      throw new Error(`embedded-json source path is disallowed by robots.txt: ${path.toString()}`);
    }
  }

  async listStores(): Promise<SourceStore[]> {
    await this.assertPublicPathAllowed(STORE_SITEMAP_PATH);
    const sitemap = await this.client.getText(STORE_SITEMAP_PATH);
    const pages = parseStoreSitemap(sitemap, this.client.baseUrl);
    const stores = new Map<string, SourceStore>();
    for (const page of pages) {
      await this.assertPublicPathAllowed(page.payloadPath);
      let payload: unknown;
      try {
        payload = JSON.parse(await this.client.getText(page.payloadPath)) as unknown;
      } catch (error) {
        throw new Error(
          `Invalid embedded-json store payload for ${page.slug}: ${errorMessage(error)}`,
          { cause: error },
        );
      }
      for (const store of parseCityStores(payload)) {
        if (!stores.has(store.externalId)) stores.set(store.externalId, store);
      }
    }
    return [...stores.values()].sort((left, right) =>
      left.externalId.localeCompare(right.externalId),
    );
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

  private async fetchPublicationContent(
    link: EmbeddedPublicationLink,
  ): Promise<CachedEmbeddedPublication> {
    await this.assertPublicPathAllowed(link.sourceUrl);
    const response = await this.client.getConditionalText(link.sourceUrl);
    if (response.notModified || response.text === null) {
      throw new Error("embedded-json source returned an unexpected 304 response");
    }
    const parsed = parseOfferPage(response.text);
    let validFrom: string | null = null;
    let validTo: string | null = null;
    let ignoredProducts = 0;
    for (const rawProduct of parsed.products) {
      const parsedProduct = EmbeddedJsonProductSchema.safeParse(rawProduct);
      if (!parsedProduct.success) {
        ignoredProducts += 1;
        continue;
      }
      const validity = embeddedJsonProductValidity(parsedProduct.data);
      validFrom = minDate(validFrom, validity.validFrom);
      validTo = maxDate(validTo, validity.validTo);
    }
    if (ignoredProducts === parsed.products.length) {
      throw new Error("Embedded product page contains no valid product records");
    }
    const title = parsed.title || link.title;
    const pageHash = sha256Canonical({
      url: link.sourceUrl,
      title,
      products: parsed.products.map((product) => canonicalJson(product)).sort(),
    });
    const publication: SourcePublication = {
      externalId: link.externalId,
      slug: link.slug,
      title,
      sourceUrl: link.sourceUrl,
      validFrom,
      validTo,
    };
    return {
      link,
      publication,
      products: parsed.products,
      pageHash,
      contentHash: combinedContentHash(EMBEDDED_JSON_PARSER_VERSION, [pageHash]),
      etag: response.etag,
      lastModified: response.lastModified,
    };
  }

  private async loadPublications(): Promise<SourcePublication[]> {
    if (!this.publicationsPromise) {
      this.publicationsPromise = (async () => {
        await this.assertPublicPathAllowed(HOME_PATH);
        const html = await this.client.getText(HOME_PATH);
        const filters = new Set(this.publicationFilters);
        const links = parseHomePublicationLinks(html, this.client.baseUrl)
          .filter((link) =>
            filters.size === 0
            || filters.has(link.externalId)
            || filters.has(link.slug),
          );
        const publications: SourcePublication[] = [];
        for (const link of links) {
          let promise = this.publicationCache.get(link.externalId);
          if (!promise) {
            promise = this.fetchPublicationContent(link).catch((error: unknown) => {
              this.publicationCache.delete(link.externalId);
              throw error;
            });
            this.publicationCache.set(link.externalId, promise);
          }
          const cached = await promise;
          publications.push(cached.publication);
        }
        return publications;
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

  private async cachedPublicationFor(
    publication: SourcePublication,
  ): Promise<CachedEmbeddedPublication> {
    let existing = this.publicationCache.get(publication.externalId);
    if (!existing) {
      const link: EmbeddedPublicationLink = {
        externalId: publication.externalId,
        slug: publication.slug ?? publication.externalId,
        sourceUrl: publication.sourceUrl,
        title: publication.title,
      };
      existing = this.fetchPublicationContent(link).catch((error: unknown) => {
        this.publicationCache.delete(publication.externalId);
        throw error;
      });
      this.publicationCache.set(publication.externalId, existing);
    }
    return existing;
  }

  async collectPublication(input: CollectPublicationInput): Promise<PublicationCollection> {
    const fetchStartedAt = performance.now();
    const cached = await this.cachedPublicationFor(input.context.publication);
    const sourceFetchMs = elapsedMs(fetchStartedAt);
    if (
      input.existing
      && input.existing.parserVersion === EMBEDDED_JSON_PARSER_VERSION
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
    for (const [index, rawProduct] of cached.products.entries()) {
      const parsed = EmbeddedJsonProductSchema.safeParse(rawProduct);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const path = issue?.path.join(".") || "item";
        errors.push(
          `Invalid item on page 1, index ${index + 1}: ${path}: ${issue?.message ?? "validation failed"}`,
        );
        continue;
      }
      if (parsed.data.preventSelling === true) {
        ignoredCount += 1;
        continue;
      }
      try {
        offers.push(
          ...mapEmbeddedJsonProduct(parsed.data, {
            publicationId: input.context.publicationId,
            storeId: input.context.storeId,
            storeExternalId: input.context.store.externalId,
            fallbackValidFrom: cached.publication.validFrom,
            fallbackValidTo: cached.publication.validTo,
          }),
        );
      } catch (error) {
        errors.push(
          `Offer ${String(parsed.data.erpNumber ?? parsed.data.productId)}: ${errorMessage(error)}`,
        );
      }
    }
    const offerMappingMs = elapsedMs(mappingStartedAt);
    return {
      unchanged: false,
      parserVersion: EMBEDDED_JSON_PARSER_VERSION,
      sourceFetchMs,
      offerMappingMs,
      snapshot: {
        sourceItemCount: cached.products.length,
        acceptedCount: offers.length,
        rejectedCount: errors.length,
        ignoredCount,
        pageCount: 1,
        contentHash: cached.contentHash,
        pages: [{
          contentHash: cached.pageHash,
          etag: cached.etag,
          lastModified: cached.lastModified,
        }],
        offers,
        errors,
      },
    };
  }
}
