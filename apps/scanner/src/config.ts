import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { repoRoot } from "./repo-root.js";

export const pilotSourceId = "pilot-chain";

export type SourceTermsStatus = "terms_not_found" | "reviewed" | "prohibited";

/** Reviewed source host and terms state, as persisted in the `sources` table. */
export interface SourceBootstrap {
  baseUrl: string | null;
  enabled: boolean;
  termsStatus: SourceTermsStatus;
}

export interface PilotChainSettings {
  baseUrl: string;
  storeAbbrevs: string[];
  requestIntervalMs: number;
  pageSize: number;
  /** Empty means all publications for the selected stores. */
  promotionIds: string[];
}

export function loadLocalEnv(): void {
  const path = resolve(repoRoot, ".env");
  if (existsSync(path)) process.loadEnvFile(path);
}

function positiveInteger(value: string | undefined, fallback: number, name: string, max: number): number {
  if (!value) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > max) {
    throw new Error(`${name} must be an integer between 1 and ${max}`);
  }
  return parsed;
}

export function pilotChainSettings(
  env: NodeJS.ProcessEnv = process.env,
  source: SourceBootstrap | null = null,
): PilotChainSettings {
  if (source?.termsStatus === "prohibited") {
    throw new Error("Source terms prohibit automated collection; the adapter stays disabled");
  }
  const enabled = env.PILOT_CHAIN_ENABLED === "true" || source?.enabled === true;
  if (!enabled) {
    throw new Error(
      "Pilot source is disabled; configure the reviewed source with `pnpm source:configure <url>` or set PILOT_CHAIN_ENABLED=true after endpoint review",
    );
  }
  const baseUrl = (env.PILOT_CHAIN_BASE_URL?.trim() || source?.baseUrl?.trim() || "").replace(/\/$/, "");
  if (!baseUrl) {
    throw new Error(
      "A reviewed source host is required; run `pnpm source:configure <url>` or set PILOT_CHAIN_BASE_URL",
    );
  }
  const parsed = new URL(baseUrl);
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error("PILOT_CHAIN_BASE_URL must be a plain HTTPS origin without credentials/query");
  }
  const storeAbbrevs = (env.PILOT_CHAIN_STORE_ABBREVS ?? "")
    .split(",")
    .map((value) => value.trim().toUpperCase())
    .filter(Boolean);
  return {
    baseUrl,
    storeAbbrevs: [...new Set(storeAbbrevs)],
    requestIntervalMs: positiveInteger(env.PILOT_CHAIN_REQUEST_INTERVAL_MS, 1500, "PILOT_CHAIN_REQUEST_INTERVAL_MS", 60_000),
    pageSize: positiveInteger(env.PILOT_CHAIN_PAGE_SIZE, 50, "PILOT_CHAIN_PAGE_SIZE", 100),
    promotionIds: [...new Set((env.PILOT_CHAIN_PROMOTION_IDS ?? "").split(",").map((value) => value.trim()).filter(Boolean))],
  };
}
