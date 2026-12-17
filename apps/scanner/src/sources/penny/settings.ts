import {
  csvValues,
  parseBaseSourceSettings,
  sourceEnvKey,
  type SourceBootstrap,
} from "../../config.js";

export const pennySourceId = "penny";
export const PENNY_ENV_PREFIX = "PENNY";

export interface PennySettings {
  baseUrl: string;
  requestIntervalMs: number;
  storeIds: string[];
  publicationFilters: string[];
}

export function pennySettings(
  env: NodeJS.ProcessEnv = process.env,
  source: SourceBootstrap | null = null,
  options: { allowEnvBaseUrl?: boolean } = {},
): PennySettings {
  const base = parseBaseSourceSettings(env, source, {
    sourceId: pennySourceId,
    envPrefix: PENNY_ENV_PREFIX,
    defaultRequestIntervalMs: 1500,
    ...(options.allowEnvBaseUrl === undefined ? {} : { allowEnvBaseUrl: options.allowEnvBaseUrl }),
  });
  return {
    baseUrl: base.baseUrl,
    requestIntervalMs: base.requestIntervalMs,
    storeIds: csvValues(env[sourceEnvKey(PENNY_ENV_PREFIX, "STORE_IDS")]),
    publicationFilters: csvValues(env[sourceEnvKey(PENNY_ENV_PREFIX, "PUBLICATION_IDS")]),
  };
}
