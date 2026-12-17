import {
  csvValues,
  parseBaseSourceSettings,
  positiveInteger,
  sourceEnvKey,
  type SourceBootstrap,
} from "../../config.js";

export const pilotChainSourceId = "pilot-chain";
export const PILOT_CHAIN_ENV_PREFIX = "PILOT_CHAIN";

export interface PilotChainSettings {
  baseUrl: string;
  storeAbbrevs: string[];
  requestIntervalMs: number;
  pageSize: number;
  /** Empty means all publications for the selected stores. */
  promotionIds: string[];
}

export function pilotChainSettings(
  env: NodeJS.ProcessEnv = process.env,
  source: SourceBootstrap | null = null,
  options: { allowEnvBaseUrl?: boolean } = {},
): PilotChainSettings {
  const base = parseBaseSourceSettings(env, source, {
    sourceId: pilotChainSourceId,
    envPrefix: PILOT_CHAIN_ENV_PREFIX,
    defaultRequestIntervalMs: 1500,
    ...(options.allowEnvBaseUrl === undefined ? {} : { allowEnvBaseUrl: options.allowEnvBaseUrl }),
  });
  const storeAbbrevs = csvValues(env[sourceEnvKey(PILOT_CHAIN_ENV_PREFIX, "STORE_ABBREVS")])
    .map((value) => value.toUpperCase());
  return {
    baseUrl: base.baseUrl,
    storeAbbrevs: [...new Set(storeAbbrevs)],
    requestIntervalMs: base.requestIntervalMs,
    pageSize: positiveInteger(
      env[sourceEnvKey(PILOT_CHAIN_ENV_PREFIX, "PAGE_SIZE")],
      50,
      sourceEnvKey(PILOT_CHAIN_ENV_PREFIX, "PAGE_SIZE"),
      100,
    ),
    promotionIds: csvValues(env[sourceEnvKey(PILOT_CHAIN_ENV_PREFIX, "PROMOTION_IDS")]),
  };
}
