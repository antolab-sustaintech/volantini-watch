import type { SourceDefinition } from "../contract.js";
import {
  STRUCTURED_JSON_REQUIRED_PATHS,
  StructuredJsonAdapter,
  type ConditionalOfferPage,
  type OfferPageRequest,
  type PublicationOffersRequest,
} from "./adapter.js";
import {
  buildDigitalGridUrl,
  buildStorePublicationsUrl,
  StructuredJsonClient,
  StructuredJsonHttpError,
  VOLANTINI_WATCH_USER_AGENT,
  type ConditionalTextResult,
  type ConditionalValidators,
  type DigitalGridUrlParams,
  type StructuredJsonClientOptions,
} from "./client.js";
import { runStructuredJsonFixture } from "./fixture.js";
import {
  paginateOfferPages,
  type PaginatedOffers,
  type PaginatedOfferItemError,
} from "./pagination.js";
import {
  parsePublications,
  parseItalianValidity,
  type StructuredJsonPublication,
} from "./publications.js";
import {
  STRUCTURED_JSON_ENV_PREFIX,
  structuredJsonSettings,
  structuredJsonSourceId,
  type StructuredJsonSettings,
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
  type StructuredJsonStore,
  type StoreRecord,
} from "./schemas.js";

export {
  STRUCTURED_JSON_ENV_PREFIX,
  structuredJsonSettings,
  structuredJsonSourceId,
  type StructuredJsonSettings,
};

export const structuredJsonSource: SourceDefinition<StructuredJsonSettings> = {
  sourceId: structuredJsonSourceId,
  envPrefix: STRUCTURED_JSON_ENV_PREFIX,
  requiredPaths: STRUCTURED_JSON_REQUIRED_PATHS,
  parseSettings: structuredJsonSettings,
  createAdapter: (settings) =>
    new StructuredJsonAdapter({
      baseUrl: settings.baseUrl,
      minIntervalMs: settings.requestIntervalMs,
      maxRetries: 2,
      storeAbbrevs: settings.storeAbbrevs,
      promotionIds: settings.promotionIds,
      pageSize: settings.pageSize,
    }),
  createRobotsProbe: (baseUrl) =>
    new StructuredJsonAdapter({ baseUrl, minIntervalMs: 1500, maxRetries: 1 }),
  runFixture: runStructuredJsonFixture,
};

export {
  StructuredJsonAdapter,
  type ConditionalOfferPage,
  type OfferPageRequest,
  type PublicationOffersRequest,
};
export {
  buildDigitalGridUrl,
  buildStorePublicationsUrl,
  StructuredJsonClient,
  StructuredJsonHttpError,
  VOLANTINI_WATCH_USER_AGENT,
  type ConditionalTextResult,
  type ConditionalValidators,
  type DigitalGridUrlParams,
  type StructuredJsonClientOptions,
};
export {
  paginateOfferPages,
  type PaginatedOffers,
  type PaginatedOfferItemError,
};
export {
  parsePublications,
  parseItalianValidity,
  type StructuredJsonPublication,
};
