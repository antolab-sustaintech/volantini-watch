import type { ScanHealth } from "./scan-health.js";
import type { ScanTimings } from "./run-scan.js";

interface SourceSummaryForOperations {
  sourceId: string;
  status: string;
  health: ScanHealth;
  stores: number;
  publications: number;
  offers: number;
  inserted: number;
  seen: number;
  rejected: number;
  ignored: number;
  unitPriced: number;
  unchangedPublications: number;
  fatalReasons: readonly string[];
  errors: readonly string[];
}

interface SummaryForOperations {
  source: string;
  mode: string;
  stores: number;
  publications: number;
  offers: number;
  inserted: number;
  seen: number;
  rejected: number;
  ignored: number;
  unitPriced: number;
  watches: number;
  matches: number;
  alerts: number;
  digestCreated: boolean;
  messagesSent: number;
  messagesPending: number;
  unchangedPublications: number;
  timings: ScanTimings;
  health: ScanHealth;
  fatalReasons: readonly string[];
  errors: readonly string[];
  sources: readonly SourceSummaryForOperations[];
}

export interface OperationalSourceSummary {
  sourceId: string;
  status: string;
  health: ScanHealth;
  fatalReasons: string[];
  errorCount: number;
  stores: number;
  publications: number;
  offers: number;
  inserted: number;
  seen: number;
  rejected: number;
  ignored: number;
  unitPriced: number;
  unchangedPublications: number;
}

export interface OperationalScanSummary {
  source: string;
  mode: string;
  health: ScanHealth;
  fatalReasons: string[];
  errorCount: number;
  stores: number;
  publications: number;
  offers: number;
  inserted: number;
  seen: number;
  rejected: number;
  ignored: number;
  unitPriced: number;
  unchangedPublications: number;
  timings: ScanTimings;
  watches: number;
  matches: number;
  alerts: number;
  digestCreated: boolean;
  messagesSent: number;
  messagesPending: number;
  sources: OperationalSourceSummary[];
}

/**
 * Log-safe scanner output for scheduled runs. It deliberately excludes offer
 * samples, source text, diagnostic filters, and arbitrary error messages.
 */
export function operationalScanSummary(summary: SummaryForOperations): OperationalScanSummary {
  return {
    source: summary.source,
    mode: summary.mode,
    health: summary.health,
    fatalReasons: [...summary.fatalReasons],
    errorCount: summary.errors.length,
    stores: summary.stores,
    publications: summary.publications,
    offers: summary.offers,
    inserted: summary.inserted,
    seen: summary.seen,
    rejected: summary.rejected,
    ignored: summary.ignored,
    unitPriced: summary.unitPriced,
    unchangedPublications: summary.unchangedPublications,
    watches: summary.watches,
    matches: summary.matches,
    alerts: summary.alerts,
    digestCreated: summary.digestCreated,
    messagesSent: summary.messagesSent,
    messagesPending: summary.messagesPending,
    timings: { ...summary.timings },
    sources: summary.sources.map((source) => ({
      sourceId: source.sourceId,
      status: source.status,
      health: source.health,
      fatalReasons: [...source.fatalReasons],
      errorCount: source.errors.length,
      stores: source.stores,
      publications: source.publications,
      offers: source.offers,
      inserted: source.inserted,
      seen: source.seen,
      rejected: source.rejected,
      ignored: source.ignored,
      unitPriced: source.unitPriced,
      unchangedPublications: source.unchangedPublications,
    })),
  };
}
