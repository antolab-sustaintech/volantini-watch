import {
  csvValues,
  parseBaseSourceSettings,
  sourceEnvKey,
  type SourceBootstrap,
} from "../../config.js";

export const nuxtPayloadSourceId = "nuxt-payload";
export const NUXT_PAYLOAD_ENV_PREFIX = "NUXT_PAYLOAD";

export interface NuxtPayloadSettings {
  baseUrl: string;
  requestIntervalMs: number;
  storeIds: string[];
  publicationFilters: string[];
}

export function nuxtPayloadSettings(
  env: NodeJS.ProcessEnv = process.env,
  source: SourceBootstrap | null = null,
  options: { allowEnvBaseUrl?: boolean } = {},
): NuxtPayloadSettings {
  const base = parseBaseSourceSettings(env, source, {
    sourceId: nuxtPayloadSourceId,
    envPrefix: NUXT_PAYLOAD_ENV_PREFIX,
    defaultRequestIntervalMs: 1500,
    ...(options.allowEnvBaseUrl === undefined ? {} : { allowEnvBaseUrl: options.allowEnvBaseUrl }),
  });
  return {
    baseUrl: base.baseUrl,
    requestIntervalMs: base.requestIntervalMs,
    storeIds: csvValues(env[sourceEnvKey(NUXT_PAYLOAD_ENV_PREFIX, "STORE_IDS")]),
    publicationFilters: csvValues(env[sourceEnvKey(NUXT_PAYLOAD_ENV_PREFIX, "PUBLICATION_IDS")]),
  };
}
