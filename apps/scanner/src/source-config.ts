import type { Sql } from "postgres";
import { configureSource, ensureSource } from "./db/repository.js";
import { pilotSourceId, type SourceTermsStatus } from "./config.js";
import { PilotChainAdapter } from "./sources/pilot-chain/index.js";

/** Paths the adapter needs before it can scan anything. */
const REQUIRED_PATHS = [
  "/services/istituzionale35/all-stores.json",
  "/it-it/promozioni/volantini.html",
] as const;

export interface SourceConfigurationResult {
  sourceId: string;
  baseUrl: string;
  termsStatus: SourceTermsStatus;
  enabled: boolean;
  checkedPaths: string[];
}

/** Accepts a plain HTTPS origin; rejects credentials, paths, queries, and fragments. */
export function normalizeSourceOrigin(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/$/, "");
  if (!trimmed) throw new Error("A source URL is required");
  const parsed = new URL(trimmed);
  if (parsed.protocol !== "https:") throw new Error("The source URL must use https");
  if (parsed.username || parsed.password) throw new Error("The source URL must not contain credentials");
  if (parsed.search || parsed.hash) throw new Error("The source URL must not contain a query or fragment");
  if (parsed.pathname !== "/") throw new Error("Provide only the origin, without a path");
  return parsed.origin;
}

/**
 * Persist the reviewed source host once, after checking the paths the adapter
 * needs. The command can verify robots.txt; it cannot decide whether automated
 * collection is permitted, so `termsStatus` is only `reviewed` when the operator
 * asserts it explicitly.
 */
export async function configurePilotSource(
  sql: Sql,
  rawUrl: string,
  options: { reviewed: boolean; displayName?: string | null },
): Promise<SourceConfigurationResult> {
  const baseUrl = normalizeSourceOrigin(rawUrl);
  const adapter = new PilotChainAdapter({ baseUrl, minIntervalMs: 1500, maxRetries: 1 });
  const checkedPaths: string[] = [];
  for (const path of REQUIRED_PATHS) {
    await adapter.assertPublicPathAllowed(path);
    checkedPaths.push(path);
  }
  const termsStatus: SourceTermsStatus = options.reviewed ? "reviewed" : "terms_not_found";
  await ensureSource(sql, pilotSourceId);
  await configureSource(sql, {
    sourceId: pilotSourceId,
    baseUrl,
    termsStatus,
    enabled: true,
    displayName: options.displayName?.trim() || null,
  });
  return { sourceId: pilotSourceId, baseUrl, termsStatus, enabled: true, checkedPaths };
}
