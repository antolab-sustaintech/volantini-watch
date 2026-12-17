import type { SourceDefinition } from "../contract.js";
import { NuxtPayloadAdapter, NUXT_PAYLOAD_REQUIRED_PATHS } from "./adapter.js";
import { runNuxtPayloadFixture } from "./fixture.js";
import {
  NUXT_PAYLOAD_ENV_PREFIX,
  nuxtPayloadSettings,
  nuxtPayloadSourceId,
  type NuxtPayloadSettings,
} from "./settings.js";

export const nuxtPayloadSource: SourceDefinition<NuxtPayloadSettings> = {
  sourceId: nuxtPayloadSourceId,
  envPrefix: NUXT_PAYLOAD_ENV_PREFIX,
  requiredPaths: NUXT_PAYLOAD_REQUIRED_PATHS,
  parseSettings: nuxtPayloadSettings,
  createAdapter: (settings) =>
    new NuxtPayloadAdapter({
      baseUrl: settings.baseUrl,
      minIntervalMs: settings.requestIntervalMs,
      maxRetries: 1,
      storeIds: settings.storeIds,
      publicationFilters: settings.publicationFilters,
    }),
  createRobotsProbe: (baseUrl) =>
    new NuxtPayloadAdapter({ baseUrl, minIntervalMs: 1500, maxRetries: 1 }),
  runFixture: runNuxtPayloadFixture,
};

export {
  NuxtPayloadAdapter,
  NUXT_PAYLOAD_PARSER_VERSION,
  NUXT_PAYLOAD_REQUIRED_PATHS,
  type NuxtPayloadAdapterOptions,
} from "./adapter.js";
export {
  NUXT_PAYLOAD_USER_AGENT,
  NuxtPayloadClient,
  NuxtPayloadHttpError,
  type NuxtPayloadClientOptions,
} from "./client.js";
export {
  mapNuxtPayloadProduct,
  type NuxtPayloadOfferMappingContext,
} from "./mapper.js";
export {
  parseCategoryPage,
  parseOffertePage,
  type ParsedNuxtPayloadCategoryPage,
} from "./publications.js";
export {
  NuxtPayloadBrandSchema,
  NuxtPayloadCategoryPageSchema,
  NuxtPayloadCategorySchema,
  NuxtPayloadOfferteGroupSchema,
  NuxtPayloadPositionSchema,
  NuxtPayloadPriceSchema,
  NuxtPayloadPriceValueSchema,
  NuxtPayloadProductSchema,
  NuxtPayloadStoreSchema,
  NuxtPayloadStoresContainerSchema,
  type NuxtPayloadCategory,
  type NuxtPayloadCategoryPage,
  type NuxtPayloadProduct,
  type NuxtPayloadStore,
} from "./schemas.js";
export {
  NUXT_PAYLOAD_ENV_PREFIX,
  nuxtPayloadSettings,
  nuxtPayloadSourceId,
  type NuxtPayloadSettings,
};
export { parseStoresPage } from "./stores.js";
