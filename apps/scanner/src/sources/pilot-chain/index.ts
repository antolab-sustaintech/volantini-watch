import type { SourceDefinition } from "../contract.js";
import {
  PILOT_CHAIN_REQUIRED_PATHS,
  PilotChainAdapter,
  type ConditionalOfferPage,
  type OfferPageRequest,
  type PublicationOffersRequest,
} from "./adapter.js";
import {
  buildDigitalGridUrl,
  buildStorePublicationsUrl,
  PilotChainClient,
  PilotChainHttpError,
  VOLANTINI_WATCH_USER_AGENT,
  type ConditionalTextResult,
  type ConditionalValidators,
  type DigitalGridUrlParams,
  type PilotChainClientOptions,
} from "./client.js";
import { runPilotFixture } from "./fixture.js";
import {
  paginateOfferPages,
  type PaginatedOffers,
  type PaginatedOfferItemError,
} from "./pagination.js";
import {
  parsePublications,
  parseItalianValidity,
  type PilotPublication,
} from "./publications.js";
import {
  PILOT_CHAIN_ENV_PREFIX,
  pilotChainSettings,
  pilotChainSourceId,
  type PilotChainSettings,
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
  type PilotStore,
  type StoreRecord,
} from "./schemas.js";

export {
  PILOT_CHAIN_ENV_PREFIX,
  pilotChainSettings,
  pilotChainSourceId,
  type PilotChainSettings,
};

export const pilotChainSource: SourceDefinition<PilotChainSettings> = {
  sourceId: pilotChainSourceId,
  envPrefix: PILOT_CHAIN_ENV_PREFIX,
  requiredPaths: PILOT_CHAIN_REQUIRED_PATHS,
  parseSettings: pilotChainSettings,
  createAdapter: (settings) =>
    new PilotChainAdapter({
      baseUrl: settings.baseUrl,
      minIntervalMs: settings.requestIntervalMs,
      maxRetries: 2,
      storeAbbrevs: settings.storeAbbrevs,
      promotionIds: settings.promotionIds,
      pageSize: settings.pageSize,
    }),
  createRobotsProbe: (baseUrl) =>
    new PilotChainAdapter({ baseUrl, minIntervalMs: 1500, maxRetries: 1 }),
  runFixture: runPilotFixture,
};

export {
  PilotChainAdapter,
  type ConditionalOfferPage,
  type OfferPageRequest,
  type PublicationOffersRequest,
};
export {
  buildDigitalGridUrl,
  buildStorePublicationsUrl,
  PilotChainClient,
  PilotChainHttpError,
  VOLANTINI_WATCH_USER_AGENT,
  type ConditionalTextResult,
  type ConditionalValidators,
  type DigitalGridUrlParams,
  type PilotChainClientOptions,
};
export {
  paginateOfferPages,
  type PaginatedOffers,
  type PaginatedOfferItemError,
};
export {
  parsePublications,
  parseItalianValidity,
  type PilotPublication,
};
