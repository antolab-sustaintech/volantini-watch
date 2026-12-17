import {
  csvValues,
  parseBaseSourceSettings,
  sourceEnvKey,
  type SourceBootstrap,
} from "../../config.js";

export const embeddedJsonSourceId = "embedded-json";
export const EMBEDDED_JSON_ENV_PREFIX = "EMBEDDED_JSON";

export interface EmbeddedJsonSettings {
  baseUrl: string;
  requestIntervalMs: number;
  storeIds: string[];
  publicationFilters: string[];
}

export function embeddedJsonSettings(
  env: NodeJS.ProcessEnv = process.env,
  source: SourceBootstrap | null = null,
  options: { allowEnvBaseUrl?: boolean } = {},
): EmbeddedJsonSettings {
  const base = parseBaseSourceSettings(env, source, {
    sourceId: embeddedJsonSourceId,
    envPrefix: EMBEDDED_JSON_ENV_PREFIX,
    defaultRequestIntervalMs: 1500,
    ...(options.allowEnvBaseUrl === undefined ? {} : { allowEnvBaseUrl: options.allowEnvBaseUrl }),
  });
  return {
    baseUrl: base.baseUrl,
    requestIntervalMs: base.requestIntervalMs,
    storeIds: csvValues(env[sourceEnvKey(EMBEDDED_JSON_ENV_PREFIX, "STORE_IDS")]),
    publicationFilters: csvValues(env[sourceEnvKey(EMBEDDED_JSON_ENV_PREFIX, "PUBLICATION_IDS")]),
  };
}
