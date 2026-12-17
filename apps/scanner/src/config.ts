import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { repoRoot } from "./repo-root.js";

export type SourceTermsStatus = "terms_not_found" | "reviewed" | "prohibited";

/** Reviewed source host and terms state, as persisted in the `sources` table. */
export interface SourceBootstrap {
  baseUrl: string | null;
  enabled: boolean;
  termsStatus: SourceTermsStatus;
}

/** Complete persisted source row used by operator commands and scans. */
export interface StoredSourceConfig extends SourceBootstrap {
  sourceId: string;
  displayName: string | null;
  termsReviewedAt: Date | null;
}

export function loadLocalEnv(): void {
  const path = resolve(repoRoot, ".env");
  if (existsSync(path)) process.loadEnvFile(path);
}

export function sourceEnvKey(prefix: string, suffix: string): string {
  return `${prefix}_${suffix}`;
}

export function positiveInteger(
  value: string | undefined,
  fallback: number,
  name: string,
  max: number,
): number {
  if (!value) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > max) {
    throw new Error(`${name} must be an integer between 1 and ${max}`);
  }
  return parsed;
}

export function csvValues(value: string | undefined): string[] {
  return [...new Set(
    (value ?? "")
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean),
  )];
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

export function isSourceScanEnabled(
  env: NodeJS.ProcessEnv,
  bootstrap: SourceBootstrap | null,
  envPrefix: string,
): boolean {
  if (bootstrap) {
    // The database kill switch and terms prohibition are authoritative. A scan
    // never re-enables a disabled or prohibited source from environment flags.
    return bootstrap.enabled && bootstrap.termsStatus !== "prohibited";
  }
  return env[sourceEnvKey(envPrefix, "ENABLED")] === "true";
}

export interface BaseSourceSettings {
  baseUrl: string;
  requestIntervalMs: number;
}

/**
 * Shared enable/base-URL/pacing validation for one source adapter. Each source
 * adds only its own endpoint-specific options on top.
 */
export function parseBaseSourceSettings(
  env: NodeJS.ProcessEnv,
  bootstrap: SourceBootstrap | null,
  options: {
    sourceId: string;
    envPrefix: string;
    defaultRequestIntervalMs?: number;
    allowEnvBaseUrl?: boolean;
  },
): BaseSourceSettings {
  if (bootstrap?.termsStatus === "prohibited") {
    throw new Error("Source terms prohibit automated collection; the adapter stays disabled");
  }
  const enabled = bootstrap ? bootstrap.enabled : env[sourceEnvKey(options.envPrefix, "ENABLED")] === "true";
  if (!enabled) {
    throw new Error(
      `Source ${options.sourceId} is disabled; configure it with \`pnpm source:configure ${options.sourceId} <https origin>\` or set ${options.envPrefix}_ENABLED=true for a local dry run`,
    );
  }
  const envBaseUrl = options.allowEnvBaseUrl === false
    ? ""
    : env[sourceEnvKey(options.envPrefix, "BASE_URL")]?.trim() ?? "";
  const rawBaseUrl = envBaseUrl || bootstrap?.baseUrl?.trim() || "";
  if (!rawBaseUrl) {
    throw new Error(
      `A reviewed source host is required; run \`pnpm source:configure ${options.sourceId} <https origin>\` or set ${options.envPrefix}_BASE_URL`,
    );
  }
  const parsed = new URL(rawBaseUrl);
  if (
    parsed.protocol !== "https:"
    || parsed.username
    || parsed.password
    || parsed.search
    || parsed.hash
    || parsed.pathname !== "/"
  ) {
    throw new Error(`${options.envPrefix}_BASE_URL must be a plain HTTPS origin without credentials/query`);
  }
  return {
    baseUrl: parsed.origin,
    requestIntervalMs: positiveInteger(
      env[sourceEnvKey(options.envPrefix, "REQUEST_INTERVAL_MS")],
      options.defaultRequestIntervalMs ?? 1500,
      sourceEnvKey(options.envPrefix, "REQUEST_INTERVAL_MS"),
      60_000,
    ),
  };
}
