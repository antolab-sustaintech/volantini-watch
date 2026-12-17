import { describe, expect, it } from "vitest";
import { operationalScanSummary } from "./scan-summary.js";

describe("operationalScanSummary", () => {
  it("contains only operational metrics and fixed failure reasons", () => {
    const summary = operationalScanSummary({
      source: "structured-json",
      mode: "live-persist",
      stores: 6,
      publications: 10,
      offers: 4_051,
      inserted: 12,
      seen: 4_039,
      rejected: 2,
      ignored: 1,
      unitPriced: 710,
      productQuery: "Private watch phrase",
      productMatches: 1,
      watches: 3,
      matches: 4,
      alerts: 1,
      digestCreated: true,
      messagesSent: 1,
      messagesPending: 0,
      unchangedPublications: 8,
      timings: {
        sourceFetchMs: 1200,
        offerMappingMs: 12,
        offerPersistenceMs: 80,
        matchingMs: 45,
        deliveryMs: 300,
      },
      health: "partial",
      fatalReasons: ["Owner profile not found; run /start in the configured Telegram bot"],
      errors: ["Sensitive source title and diagnostic detail"],
      sampleOffers: [{ rawTitle: "Sensitive offer title" }],
      sources: [{
        sourceId: "structured-json",
        status: "scanned",
        stores: 6,
        publications: 10,
        offers: 4_051,
        inserted: 12,
        seen: 4_039,
        rejected: 2,
        ignored: 1,
        unitPriced: 710,
        unchangedPublications: 8,
        health: "partial",
        fatalReasons: [],
        errors: ["Sensitive source title and diagnostic detail"],
      }],
    } as Parameters<typeof operationalScanSummary>[0]);

    expect(summary).toEqual({
      source: "structured-json",
      mode: "live-persist",
      health: "partial",
      fatalReasons: ["Owner profile not found; run /start in the configured Telegram bot"],
      errorCount: 1,
      stores: 6,
      publications: 10,
      offers: 4_051,
      inserted: 12,
      seen: 4_039,
      rejected: 2,
      ignored: 1,
      unitPriced: 710,
      unchangedPublications: 8,
      watches: 3,
      matches: 4,
      alerts: 1,
      digestCreated: true,
      messagesSent: 1,
      messagesPending: 0,
      timings: {
        sourceFetchMs: 1200,
        offerMappingMs: 12,
        offerPersistenceMs: 80,
        matchingMs: 45,
        deliveryMs: 300,
      },
      sources: [{
        sourceId: "structured-json",
        status: "scanned",
        health: "partial",
        fatalReasons: [],
        errorCount: 1,
        stores: 6,
        publications: 10,
        offers: 4_051,
        inserted: 12,
        seen: 4_039,
        rejected: 2,
        ignored: 1,
        unitPriced: 710,
        unchangedPublications: 8,
      }],
    });
    const serialized = JSON.stringify(summary);
    expect(serialized).not.toContain("Sensitive");
    expect(serialized).not.toContain("Private watch");
    expect(serialized).not.toContain("sampleOffers");
    expect(serialized).not.toContain("productQuery");
    expect(serialized).not.toContain('"errors"');
  });
});
