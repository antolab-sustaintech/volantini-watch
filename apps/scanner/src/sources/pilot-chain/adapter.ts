import { createHash } from "node:crypto";
import {
  buildDigitalGridUrl,
  buildStorePublicationsUrl,
  PilotChainClient,
  type ConditionalValidators,
  type PilotChainClientOptions,
} from "./client.js";
import {
  paginateOfferPages,
  type PaginatedOffers,
} from "./pagination.js";
import {
  parseDigitalGridResponse,
  parseStoresResponse,
  type ParsedOfferPage,
  type PilotStore,
} from "./schemas.js";
import {
  parsePublications,
  type PilotPublication,
} from "./publications.js";

const ALL_STORES_PATH = "/services/istituzionale35/all-stores.json";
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

export class PilotChainAdapter {
  private readonly client: PilotChainClient;

  constructor(options: PilotChainClientOptions) {
    this.client = new PilotChainClient(options);
  }

  async assertPublicPathAllowed(path: string | URL): Promise<void> {
    if (!(await this.client.isPathAllowedByRobots(path))) {
      throw new Error(`Pilot Chain path is disallowed by robots.txt: ${path.toString()}`);
    }
  }

  async listStores(): Promise<PilotStore[]> {
    return parseStoresResponse(await this.client.getJson(ALL_STORES_PATH));
  }

  async listPublications(abbrev: string): Promise<PilotPublication[]> {
    const url = buildStorePublicationsUrl(this.client.baseUrl, abbrev);
    return parsePublications(await this.client.getText(url), url);
  }

  async getOfferPage(request: OfferPageRequest): Promise<ParsedOfferPage> {
    const result = await this.getOfferPageContent(request);
    if (result.notModified) throw new Error("Pilot Chain returned an unexpected 304 response");
    return result.page;
  }

  async getOfferPageContent(
    request: OfferPageRequest,
    validators: ConditionalValidators = {},
  ): Promise<ConditionalOfferPage> {
    const url = buildDigitalGridUrl(this.client.baseUrl, request);
    const response = await this.client.getConditionalText(url, validators);
    if (response.notModified) {
      return { notModified: true, etag: response.etag, lastModified: response.lastModified };
    }
    if (response.text === null) throw new Error("Pilot Chain returned an empty offer page body");
    const page = parseDigitalGridResponse(JSON.parse(response.text) as unknown);
    if (page.status !== "OK" || page.errorCode !== 200) {
      throw new Error(
        `Pilot Chain offer page returned status=${page.status}, error_code=${page.errorCode}`,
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
}
