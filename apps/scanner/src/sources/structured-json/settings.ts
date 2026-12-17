import {
  csvValues,
  parseBaseSourceSettings,
  positiveInteger,
  sourceEnvKey,
  type SourceBootstrap,
} from "../../config.js";

export const structuredJsonSourceId = "structured-json";
export const STRUCTURED_JSON_ENV_PREFIX = "STRUCTURED_JSON";

export interface StructuredJsonSettings {
  baseUrl: string;
  storeAbbrevs: string[];
  requestIntervalMs: number;
  pageSize: number;
  /** Empty means all publications for the selected stores. */
  promotionIds: string[];
}

export function structuredJsonSettings(
  env: NodeJS.ProcessEnv = process.env,
  source: SourceBootstrap | null = null,
  options: { allowEnvBaseUrl?: boolean } = {},
): StructuredJsonSettings {
  const base = parseBaseSourceSettings(env, source, {
    sourceId: structuredJsonSourceId,
    envPrefix: STRUCTURED_JSON_ENV_PREFIX,
    defaultRequestIntervalMs: 1500,
    ...(options.allowEnvBaseUrl === undefined ? {} : { allowEnvBaseUrl: options.allowEnvBaseUrl }),
  });
  const storeAbbrevs = csvValues(env[sourceEnvKey(STRUCTURED_JSON_ENV_PREFIX, "STORE_ABBREVS")])
    .map((value) => value.toUpperCase());
  return {
    baseUrl: base.baseUrl,
    storeAbbrevs: [...new Set(storeAbbrevs)],
    requestIntervalMs: base.requestIntervalMs,
    pageSize: positiveInteger(
      env[sourceEnvKey(STRUCTURED_JSON_ENV_PREFIX, "PAGE_SIZE")],
      50,
      sourceEnvKey(STRUCTURED_JSON_ENV_PREFIX, "PAGE_SIZE"),
      100,
    ),
    promotionIds: csvValues(env[sourceEnvKey(STRUCTURED_JSON_ENV_PREFIX, "PROMOTION_IDS")]),
  };
}
