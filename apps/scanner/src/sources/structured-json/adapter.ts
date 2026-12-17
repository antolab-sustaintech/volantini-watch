import { createHash } from "node:crypto";
import type {
  CollectPublicationInput,
  PublicationCollection,
  SourceAdapter,
  SourcePublication,
  SourceStore,
} from "../contract.js";
import type { ScanLocation } from "../../store-selection.js";
import { selectStoresToScan } from "../../store-selection.js";
import {
  buildDigitalGridUrl,
  buildStorePublicationsUrl,
  StructuredJsonClient,
  type ConditionalValidators,
  type StructuredJsonClientOptions,
} from "./client.js";
import {
  fetchPublicationContent,
  STRUCTURED_JSON_PARSER_VERSION,
} from "./content.js";
import { mapStructuredJsonOffer } from "./mapper.js";
import {
  paginateOfferPages,
  type PaginatedOffers,
} from "./pagination.js";
import {
  parsePublications,
  type StructuredJsonPublication,
} from "./publications.js";
import {
  parseDigitalGridResponse,
  parseStoresResponse,
  type ParsedOfferPage,
  type StructuredJsonStore,
} from "./schemas.js";
import { structuredJsonSourceId } from "./settings.js";

const ALL_STORES_PATH = "/services/istituzionale35/all-stores.json";
const PUBLICATIONS_PATH = "/it-it/promozioni/volantini.html";
export const STRUCTURED_JSON_REQUIRED_PATHS = [ALL_STORES_PATH, PUBLICATIONS_PATH] as const;
const DEFAULT_PAGE_SIZE = 20;
const DEFAULT_MAX_PAGES = 50;

export interface OfferPageRequest {
  abbrev: string;
  codPromo: string;
  page: number;
  rows: number;
}

export interface PublicationOffersRequest {
  abbrev: string;
  codPromo: string;
  rows?: number;
  maxPages?: number;
}

export type ConditionalOfferPage =
  | { notModified: true; etag: string | null; lastModified: string | null }
  | {
      notModified: false;
      page: ParsedOfferPage;
      contentHash: string;
      etag: string | null;
      lastModified: string | null;
    };

export interface StructuredJsonAdapterOptions extends StructuredJsonClientOptions {
  storeAbbrevs?: readonly string[];
  promotionIds?: readonly string[];
  pageSize?: number;
}

function toSourceStore(store: StructuredJsonStore): SourceStore {
  return {
    externalId: store.abbrev,
    name: store.name,
    description: store.description,
    city: store.city,
    province: store.province,
    cap: store.zipCode,
    lat: store.lat,
    lon: store.lon,
    isClosed: store.closed,
  };
}

export class StructuredJsonAdapter implements SourceAdapter {
  readonly sourceId = structuredJsonSourceId;
  readonly requiredPaths = STRUCTURED_JSON_REQUIRED_PATHS;
  private readonly client: StructuredJsonClient;
  private readonly storeAbbrevs: readonly string[];
  private readonly promotionIds: readonly string[];
  private readonly pageSize: number;

  constructor(options: StructuredJsonAdapterOptions) {
    this.client = new StructuredJsonClient(options);
    this.storeAbbrevs = (options.storeAbbrevs ?? []).map((value) => value.toUpperCase());
    this.promotionIds = options.promotionIds ?? [];
    this.pageSize = options.pageSize ?? DEFAULT_PAGE_SIZE;
  }

  async assertPublicPathAllowed(path: string | URL): Promise<void> {
    if (!(await this.client.isPathAllowedByRobots(path))) {
      throw new Error(`structured-json path is disallowed by robots.txt: ${path.toString()}`);
    }
  }

  async listStores(): Promise<SourceStore[]> {
    await this.assertPublicPathAllowed(ALL_STORES_PATH);
    return parseStoresResponse(await this.client.getJson(ALL_STORES_PATH)).map(toSourceStore);
  }

  selectStores(
    stores: readonly SourceStore[],
    locations: readonly ScanLocation[],
  ): SourceStore[] {
    if (this.storeAbbrevs.length > 0) {
      const requested = new Set(this.storeAbbrevs);
      return stores
        .filter((store) => requested.has(store.externalId.toUpperCase()) && !store.isClosed)
        .sort((left, right) => left.externalId.localeCompare(right.externalId));
    }
    const selectedIds = new Set(
      selectStoresToScan(stores, locations).map((store) => store.externalId),
    );
    return stores.filter((store) => selectedIds.has(store.externalId));
  }

  selectionErrors(stores: readonly SourceStore[]): string[] {
    if (this.storeAbbrevs.length === 0) return [];
    const byId = new Map(stores.map((store) => [store.externalId.toUpperCase(), store]));
    return this.storeAbbrevs
      .filter((id) => {
        const store = byId.get(id);
        return !store || store.isClosed;
      })
      .map((id) => `Store is missing or closed: ${id}`);
  }

  async listPublications(store: SourceStore): Promise<SourcePublication[]> {
    const url = buildStorePublicationsUrl(this.client.baseUrl, store.externalId);
    await this.assertPublicPathAllowed(url);
    const parsed = parsePublications(await this.client.getText(url), url);
    const requested = new Set(this.promotionIds);
    const publications = requested.size === 0
      ? parsed
      : parsed.filter((publication) => requested.has(publication.codPromo));
    return publications.map((publication) => this.toSourcePublication(publication));
  }

  publicationSelectionErrors(
    store: SourceStore,
    publications: readonly SourcePublication[],
  ): string[] {
    const found = new Set(publications.map((publication) => publication.externalId));
    return this.promotionIds
      .filter((id) => !found.has(id))
      .map((id) => `Promotion ${id} was not found at ${store.externalId}`);
  }

  private toSourcePublication(publication: StructuredJsonPublication): SourcePublication {
    const filename = new URL(publication.digitalGridUrl).pathname.split("/").pop();
    return {
      externalId: publication.codPromo,
      slug: filename
        ? filename.replace(/\.html$/, "").replace(/^volantino-digitale\./, "")
        : null,
      title: publication.title ?? `Promotion ${publication.codPromo}`,
      sourceUrl: publication.digitalGridUrl,
      validFrom: publication.startDate,
      validTo: publication.endDate,
    };
  }

  async getOfferPage(request: OfferPageRequest): Promise<ParsedOfferPage> {
    const result = await this.getOfferPageContent(request);
    if (result.notModified) throw new Error("structured-json returned an unexpected 304 response");
    return result.page;
  }

  async getOfferPageContent(
    request: OfferPageRequest,
    validators: ConditionalValidators = {},
  ): Promise<ConditionalOfferPage> {
    const url = buildDigitalGridUrl(this.client.baseUrl, request);
    await this.assertPublicPathAllowed(url);
    const response = await this.client.getConditionalText(url, validators);
    if (response.notModified) {
      return { notModified: true, etag: response.etag, lastModified: response.lastModified };
    }
    if (response.text === null) throw new Error("structured-json returned an empty offer page body");
    const page = parseDigitalGridResponse(JSON.parse(response.text) as unknown);
    if (page.status !== "OK" || page.errorCode !== 200) {
      throw new Error(
        `structured-json offer page returned status=${page.status}, error_code=${page.errorCode}`,
      );
    }
    return {
      notModified: false,
      page,
      contentHash: createHash("sha256").update(response.text).digest("hex"),
      etag: response.etag,
      lastModified: response.lastModified,
    };
  }

  getPublicationOffers(
    request: PublicationOffersRequest,
  ): Promise<PaginatedOffers> {
    const rows = request.rows ?? DEFAULT_PAGE_SIZE;
    return paginateOfferPages(
      (page) =>
        this.getOfferPage({
          abbrev: request.abbrev,
          codPromo: request.codPromo,
          page,
          rows,
        }),
      request.maxPages ?? DEFAULT_MAX_PAGES,
    );
  }

  async collectPublication(input: CollectPublicationInput): Promise<PublicationCollection> {
    const { context, existing, maxPages } = input;
    const storeExternalId = context.store.externalId;
    const publicationExternalId = context.publication.externalId;
    const endpoint = buildDigitalGridUrl(this.client.baseUrl, {
      abbrev: storeExternalId,
      codPromo: publicationExternalId,
      page: 0,
      rows: this.pageSize,
    });
    await this.assertPublicPathAllowed(endpoint);

    const fetchStartedAt = performance.now();
    const fetched = await fetchPublicationContent(
      (request) => {
        const rows = request.rows ?? this.pageSize;
        return this.getOfferPageContent({
          abbrev: storeExternalId,
          codPromo: publicationExternalId,
          page: request.page,
          rows,
        }, { etag: request.etag, lastModified: request.lastModified });
      },
      existing,
      STRUCTURED_JSON_PARSER_VERSION,
      maxPages,
    );
    const sourceFetchMs = Math.max(0, Math.round(performance.now() - fetchStartedAt));
    if (fetched.unchanged) {
      return { unchanged: true, content: fetched.content, sourceFetchMs, offerMappingMs: 0 };
    }

    const snapshot = fetched.snapshot;
    const errors = snapshot.invalidItems.map((invalid) => {
      const issue = invalid.error.issues[0];
      const path = issue?.path.join(".") || "item";
      return `Invalid item on page ${invalid.page + 1}, index ${invalid.index + 1}: ${path}: ${issue?.message ?? "validation failed"}`;
    });
    const mappingStartedAt = performance.now();
    const offers = [];
    for (const item of snapshot.items) {
      try {
        offers.push(
          mapStructuredJsonOffer(item, {
            publicationId: context.publicationId,
            storeAbbrev: storeExternalId,
            storeId: context.storeId,
            fallbackValidFrom: context.publication.validFrom,
            fallbackValidTo: context.publication.validTo,
          }),
        );
      } catch (error) {
        errors.push(`Offer ${item.code}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    const offerMappingMs = Math.max(0, Math.round(performance.now() - mappingStartedAt));
    return {
      unchanged: false,
      parserVersion: STRUCTURED_JSON_PARSER_VERSION,
      sourceFetchMs,
      offerMappingMs,
      snapshot: {
        sourceItemCount: snapshot.itemFound,
        acceptedCount: offers.length,
        rejectedCount: errors.length,
        ignoredCount: snapshot.ignoredItemCount,
        pageCount: snapshot.pageCount,
        contentHash: snapshot.contentHash,
        pages: snapshot.pages,
        offers,
        errors,
      },
    };
  }
}
