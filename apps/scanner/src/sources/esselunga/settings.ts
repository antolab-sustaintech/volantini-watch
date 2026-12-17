import {
  csvValues,
  parseBaseSourceSettings,
  positiveInteger,
  sourceEnvKey,
  type SourceBootstrap,
} from "../../config.js";

export const esselungaSourceId = "esselunga";
export const ESSELUNGA_ENV_PREFIX = "ESSELUNGA";

export interface EsselungaSettings {
  baseUrl: string;
  storeAbbrevs: string[];
  requestIntervalMs: number;
  pageSize: number;
  /** Empty means all publications for the selected stores. */
  promotionIds: string[];
}

export function esselungaSettings(
  env: NodeJS.ProcessEnv = process.env,
  source: SourceBootstrap | null = null,
  options: { allowEnvBaseUrl?: boolean } = {},
): EsselungaSettings {
  const base = parseBaseSourceSettings(env, source, {
    sourceId: esselungaSourceId,
    envPrefix: ESSELUNGA_ENV_PREFIX,
    defaultRequestIntervalMs: 1500,
    ...(options.allowEnvBaseUrl === undefined ? {} : { allowEnvBaseUrl: options.allowEnvBaseUrl }),
  });
  const storeAbbrevs = csvValues(env[sourceEnvKey(ESSELUNGA_ENV_PREFIX, "STORE_ABBREVS")])
    .map((value) => value.toUpperCase());
  return {
    baseUrl: base.baseUrl,
    storeAbbrevs: [...new Set(storeAbbrevs)],
    requestIntervalMs: base.requestIntervalMs,
    pageSize: positiveInteger(
      env[sourceEnvKey(ESSELUNGA_ENV_PREFIX, "PAGE_SIZE")],
      50,
      sourceEnvKey(ESSELUNGA_ENV_PREFIX, "PAGE_SIZE"),
      100,
    ),
    promotionIds: csvValues(env[sourceEnvKey(ESSELUNGA_ENV_PREFIX, "PROMOTION_IDS")]),
  };
}
