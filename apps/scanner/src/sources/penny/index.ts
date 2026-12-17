import type { SourceDefinition } from "../contract.js";
import { PennyAdapter, PENNY_REQUIRED_PATHS } from "./adapter.js";
import { runPennyFixture } from "./fixture.js";
import {
  PENNY_ENV_PREFIX,
  pennySettings,
  pennySourceId,
  type PennySettings,
} from "./settings.js";

export const pennySource: SourceDefinition<PennySettings> = {
  sourceId: pennySourceId,
  envPrefix: PENNY_ENV_PREFIX,
  requiredPaths: PENNY_REQUIRED_PATHS,
  parseSettings: pennySettings,
  createAdapter: (settings) =>
    new PennyAdapter({
      baseUrl: settings.baseUrl,
      minIntervalMs: settings.requestIntervalMs,
      maxRetries: 1,
      storeIds: settings.storeIds,
      publicationFilters: settings.publicationFilters,
    }),
  createRobotsProbe: (baseUrl) =>
    new PennyAdapter({ baseUrl, minIntervalMs: 1500, maxRetries: 1 }),
  runFixture: runPennyFixture,
};

export {
  PennyAdapter,
  PENNY_PARSER_VERSION,
  PENNY_REQUIRED_PATHS,
  type PennyAdapterOptions,
} from "./adapter.js";
export {
  PENNY_USER_AGENT,
  PennyClient,
  PennyHttpError,
  type PennyClientOptions,
} from "./client.js";
export {
  mapPennyProduct,
  type PennyOfferMappingContext,
} from "./mapper.js";
export {
  parseCategoryPage,
  parseOffertePage,
  type ParsedPennyCategoryPage,
} from "./publications.js";
export {
  PennyBrandSchema,
  PennyCategoryPageSchema,
  PennyCategorySchema,
  PennyOfferteGroupSchema,
  PennyPositionSchema,
  PennyPriceSchema,
  PennyPriceValueSchema,
  PennyProductSchema,
  PennyStoreSchema,
  PennyStoresContainerSchema,
  type PennyCategory,
  type PennyCategoryPage,
  type PennyProduct,
  type PennyStore,
} from "./schemas.js";
export {
  PENNY_ENV_PREFIX,
  pennySettings,
  pennySourceId,
  type PennySettings,
};
export { parseStoresPage } from "./stores.js";
