import type { SourceDefinition } from "../contract.js";
import {
  EmbeddedJsonAdapter,
  EMBEDDED_JSON_REQUIRED_PATHS,
} from "./adapter.js";
import { runEmbeddedJsonFixture } from "./fixture.js";
import {
  EMBEDDED_JSON_ENV_PREFIX,
  embeddedJsonSettings,
  embeddedJsonSourceId,
  type EmbeddedJsonSettings,
} from "./settings.js";

export const embeddedJsonSource: SourceDefinition<EmbeddedJsonSettings> = {
  sourceId: embeddedJsonSourceId,
  envPrefix: EMBEDDED_JSON_ENV_PREFIX,
  requiredPaths: EMBEDDED_JSON_REQUIRED_PATHS,
  parseSettings: embeddedJsonSettings,
  createAdapter: (settings) =>
    new EmbeddedJsonAdapter({
      baseUrl: settings.baseUrl,
      minIntervalMs: settings.requestIntervalMs,
      maxRetries: 2,
      storeIds: settings.storeIds,
      publicationFilters: settings.publicationFilters,
    }),
  createRobotsProbe: (baseUrl) =>
    new EmbeddedJsonAdapter({ baseUrl, minIntervalMs: 1500, maxRetries: 1 }),
  runFixture: runEmbeddedJsonFixture,
};

export {
  EmbeddedJsonAdapter,
  EMBEDDED_JSON_PARSER_VERSION,
  EMBEDDED_JSON_REQUIRED_PATHS,
  type EmbeddedJsonAdapterOptions,
} from "./adapter.js";
export {
  EMBEDDED_JSON_USER_AGENT,
  EmbeddedJsonClient,
  EmbeddedJsonHttpError,
  type EmbeddedJsonClientOptions,
  type EmbeddedJsonTextResult,
  type EmbeddedJsonValidators,
} from "./client.js";
export {
  embeddedJsonProductValidity,
  mapEmbeddedJsonProduct,
  type EmbeddedJsonOfferMappingContext,
} from "./mapper.js";
export {
  parseCityStores,
  parseHomePublicationLinks,
  parseOfferPage,
  parseStoreSitemap,
  type EmbeddedPublicationLink,
  type ParsedOfferPage,
  type StoreSitemapPage,
} from "./parsers.js";
export {
  EmbeddedJsonBasePriceSchema,
  EmbeddedJsonDiscountSchema,
  EmbeddedJsonLoyaltyPriceSchema,
  EmbeddedJsonPackagingSchema,
  EmbeddedJsonPriceCoreSchema,
  EmbeddedJsonPriceGroupSchema,
  EmbeddedJsonProductSchema,
  EmbeddedJsonStoreSchema,
  type EmbeddedJsonLoyaltyPrice,
  type EmbeddedJsonPriceCore,
  type EmbeddedJsonPriceGroup,
  type EmbeddedJsonProduct,
  type EmbeddedJsonStore,
} from "./schemas.js";
export {
  EMBEDDED_JSON_ENV_PREFIX,
  embeddedJsonSettings,
  embeddedJsonSourceId,
  type EmbeddedJsonSettings,
};
