import type { Sql } from "postgres";
import {
  configureSource,
  ensureSource,
  listSourceConfigs,
  readSourceConfig,
  setSourceEnabled,
} from "./db/repository.js";
import {
  isSourceScanEnabled,
  normalizeSourceOrigin,
  type StoredSourceConfig,
  type SourceTermsStatus,
} from "./config.js";
import {
  getSourceDefinition,
  listSourceDefinitions,
  resolveSourceDefinition,
} from "./sources/registry.js";

export { normalizeSourceOrigin };

export interface SourceConfigurationResult {
  sourceId: string;
  baseUrl: string;
  termsStatus: SourceTermsStatus;
  enabled: boolean;
  checkedPaths: string[];
}

export interface SourceInspectionRow {
  sourceId: string;
  registered: boolean;
  configured: boolean;
  baseUrl: string | null;
  termsStatus: SourceTermsStatus | null;
  termsReviewedAt: Date | null;
  displayName: string | null;
  enabled: boolean;
  scanActive: boolean;
  requiredPaths: string[];
}

/**
 * Persist the reviewed host for one registered source after checking the exact
 * paths that adapter declares it needs. The command verifies robots.txt; it
 * cannot judge whether automated collection is permitted, so `termsStatus` is
 * only `reviewed` when the operator asserts it explicitly.
 */
export async function configureRegisteredSource(
  sql: Sql,
  input: {
    sourceId: string | null;
    url: string;
    reviewed: boolean;
    displayName?: string | null;
  },
): Promise<SourceConfigurationResult> {
  const definition = resolveSourceDefinition(input.sourceId);
  const baseUrl = normalizeSourceOrigin(input.url);
  const probe = definition.createRobotsProbe(baseUrl);
  const checkedPaths: string[] = [];
  for (const path of definition.requiredPaths) {
    await probe.assertPublicPathAllowed(path);
    checkedPaths.push(path);
  }
  const termsStatus: SourceTermsStatus = input.reviewed ? "reviewed" : "terms_not_found";
  await ensureSource(sql, definition.sourceId);
  await configureSource(sql, {
    sourceId: definition.sourceId,
    baseUrl,
    termsStatus,
    enabled: true,
    displayName: input.displayName?.trim() || null,
  });
  return {
    sourceId: definition.sourceId,
    baseUrl,
    termsStatus,
    enabled: true,
    checkedPaths,
  };
}

export async function setRegisteredSourceEnabled(
  sql: Sql,
  sourceId: string,
  enabled: boolean,
): Promise<{ sourceId: string; enabled: boolean }> {
  const definition = getSourceDefinition(sourceId);
  if (enabled) {
    const current = await readSourceConfig(sql, definition.sourceId);
    if (!current || !current.baseUrl) {
      throw new Error(
        `Source ${definition.sourceId} is not configured; run \`pnpm source:configure ${definition.sourceId} <https origin>\` first`,
      );
    }
    if (current.termsStatus === "prohibited") {
      throw new Error("Source terms prohibit automated collection; the source cannot be enabled");
    }
  } else {
    await ensureSource(sql, definition.sourceId);
  }
  await setSourceEnabled(sql, definition.sourceId, enabled);
  return { sourceId: definition.sourceId, enabled };
}

export async function inspectSources(
  sql: Sql,
  env: NodeJS.ProcessEnv = process.env,
  sourceFilter?: string | null,
): Promise<SourceInspectionRow[]> {
  const definitions = listSourceDefinitions();
  if (sourceFilter) getSourceDefinition(sourceFilter);
  const configured = new Map<string, StoredSourceConfig>(
    (await listSourceConfigs(sql)).map((row) => [row.sourceId, row]),
  );
  const ids = new Set<string>([
    ...configured.keys(),
    ...definitions.map((definition) => definition.sourceId),
  ]);
  const rows: SourceInspectionRow[] = [];
  for (const sourceId of [...ids].sort()) {
    if (sourceFilter && sourceId !== sourceFilter) continue;
    const definition = definitions.find((entry) => entry.sourceId === sourceId) ?? null;
    const config = configured.get(sourceId) ?? null;
    rows.push({
      sourceId,
      registered: definition !== null,
      configured: config !== null,
      baseUrl: config?.baseUrl ?? null,
      termsStatus: config?.termsStatus ?? null,
      termsReviewedAt: config?.termsReviewedAt ?? null,
      displayName: config?.displayName ?? null,
      enabled: config?.enabled ?? false,
      scanActive: definition
        ? isSourceScanEnabled(env, config, definition.envPrefix)
        : false,
      requiredPaths: definition ? [...definition.requiredPaths] : [],
    });
  }
  return rows;
}
