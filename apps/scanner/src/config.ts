import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { repoRoot } from "./repo-root.js";

export const pilotSourceId = "pilot-chain";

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

export function pilotChainSettings(env: NodeJS.ProcessEnv = process.env): PilotChainSettings {
  if (env.PILOT_CHAIN_ENABLED !== "true") {
    throw new Error("Pilot source is disabled; set PILOT_CHAIN_ENABLED=true after endpoint review");
  }
  const baseUrl = env.PILOT_CHAIN_BASE_URL?.trim().replace(/\/$/, "");
  if (!baseUrl) throw new Error("PILOT_CHAIN_BASE_URL is required for a live scan");
  const parsed = new URL(baseUrl);
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error("PILOT_CHAIN_BASE_URL must be a plain HTTPS origin without credentials/query");
  }
  const storeAbbrevs = (env.PILOT_CHAIN_STORE_ABBREVS ?? "")
    .split(",")
    .map((value) => value.trim().toUpperCase())
    .filter(Boolean);
  if (storeAbbrevs.length === 0 || storeAbbrevs.some((value) => !/^[A-Z0-9]+$/.test(value))) {
    throw new Error("PILOT_CHAIN_STORE_ABBREVS must contain comma-separated public store abbreviations");
  }
  return {
    baseUrl,
    storeAbbrevs: [...new Set(storeAbbrevs)],
    requestIntervalMs: positiveInteger(env.PILOT_CHAIN_REQUEST_INTERVAL_MS, 1500, "PILOT_CHAIN_REQUEST_INTERVAL_MS", 60_000),
    pageSize: positiveInteger(env.PILOT_CHAIN_PAGE_SIZE, 50, "PILOT_CHAIN_PAGE_SIZE", 100),
    promotionIds: [...new Set((env.PILOT_CHAIN_PROMOTION_IDS ?? "").split(",").map((value) => value.trim()).filter(Boolean))],
  };
}
