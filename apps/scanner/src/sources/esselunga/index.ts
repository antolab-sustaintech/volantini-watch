import type { SourceDefinition } from "../contract.js";
import {
  ESSELUNGA_REQUIRED_PATHS,
  EsselungaAdapter,
  type ConditionalOfferPage,
  type OfferPageRequest,
  type PublicationOffersRequest,
} from "./adapter.js";
import {
  buildDigitalGridUrl,
  buildStorePublicationsUrl,
  EsselungaClient,
  EsselungaHttpError,
  VOLANTINI_WATCH_USER_AGENT,
  type ConditionalTextResult,
  type ConditionalValidators,
  type DigitalGridUrlParams,
  type EsselungaClientOptions,
} from "./client.js";
import { runEsselungaFixture } from "./fixture.js";
import {
  paginateOfferPages,
  type PaginatedOffers,
  type PaginatedOfferItemError,
} from "./pagination.js";
import {
  parsePublications,
  parseItalianValidity,
  type EsselungaPublication,
} from "./publications.js";
import {
  ESSELUNGA_ENV_PREFIX,
  esselungaSettings,
  esselungaSourceId,
  type EsselungaSettings,
} from "./settings.js";

export {
  AllStoresResponseSchema,
  DigitalGridItemSchema,
  DigitalGridResponseSchema,
  StoreRecordSchema,
  parseDigitalGridItem,
  parseDigitalGridResponse,
  parseStoresResponse,
  type AllStoresResponse,
  type DigitalGridItem,
  type DigitalGridResponse,
  type OfferItemError,
  type ParsedOfferPage,
  type EsselungaStore,
  type StoreRecord,
} from "./schemas.js";

export {
  ESSELUNGA_ENV_PREFIX,
  esselungaSettings,
  esselungaSourceId,
  type EsselungaSettings,
};

export const esselungaSource: SourceDefinition<EsselungaSettings> = {
  sourceId: esselungaSourceId,
  envPrefix: ESSELUNGA_ENV_PREFIX,
  requiredPaths: ESSELUNGA_REQUIRED_PATHS,
  parseSettings: esselungaSettings,
  createAdapter: (settings) =>
    new EsselungaAdapter({
      baseUrl: settings.baseUrl,
      minIntervalMs: settings.requestIntervalMs,
      maxRetries: 2,
      storeAbbrevs: settings.storeAbbrevs,
      promotionIds: settings.promotionIds,
      pageSize: settings.pageSize,
    }),
  createRobotsProbe: (baseUrl) =>
    new EsselungaAdapter({ baseUrl, minIntervalMs: 1500, maxRetries: 1 }),
  runFixture: runEsselungaFixture,
};

export {
  EsselungaAdapter,
  type ConditionalOfferPage,
  type OfferPageRequest,
  type PublicationOffersRequest,
};
export {
  buildDigitalGridUrl,
  buildStorePublicationsUrl,
  EsselungaClient,
  EsselungaHttpError,
  VOLANTINI_WATCH_USER_AGENT,
  type ConditionalTextResult,
  type ConditionalValidators,
  type DigitalGridUrlParams,
  type EsselungaClientOptions,
};
export {
  paginateOfferPages,
  type PaginatedOffers,
  type PaginatedOfferItemError,
};
export {
  parsePublications,
  parseItalianValidity,
  type EsselungaPublication,
};
