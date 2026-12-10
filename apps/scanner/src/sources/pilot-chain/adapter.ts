import {
  buildDigitalGridUrl,
  buildStorePublicationsUrl,
  PilotChainClient,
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
    const url = buildDigitalGridUrl(this.client.baseUrl, request);
    const page = parseDigitalGridResponse(await this.client.getJson(url));
    if (page.status !== "OK" || page.errorCode !== 200) {
      throw new Error(
        `Pilot Chain offer page returned status=${page.status}, error_code=${page.errorCode}`,
      );
    }
    return page;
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
