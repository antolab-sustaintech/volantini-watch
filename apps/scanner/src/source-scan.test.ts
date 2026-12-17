import { describe, expect, it } from "vitest";
import type { OfferRecord } from "./db/repository.js";
import { scanSource } from "./source-scan.js";
import type {
  CollectPublicationInput,
  PublicationCollection,
  SourceAdapter,
  SourcePublication,
  SourceStore,
} from "./sources/contract.js";
import type { ScanLocation } from "./store-selection.js";

const storeA: SourceStore = {
  externalId: "STORE-A",
  name: "Synthetic store A",
  description: null,
  city: "Synthetic city",
  province: "AA",
  cap: "00000",
  lat: 45,
  lon: 9,
  isClosed: false,
};

const storeB: SourceStore = {
  ...storeA,
  externalId: "STORE-B",
  name: "Synthetic store B",
};

function publication(store: SourceStore): SourcePublication {
  return {
    externalId: `pub-${store.externalId}`,
    slug: `pub-${store.externalId}`,
    title: `Synthetic publication ${store.externalId}`,
    sourceUrl: `https://source.invalid/publications/${store.externalId}`,
    validFrom: "2027-01-07",
    validTo: "2027-01-13",
  };
}

function offer(input: CollectPublicationInput): OfferRecord {
  return {
    publicationId: input.context.publicationId,
    storeId: input.context.storeId,
    sourceOfferId: "synthetic-offer",
    productCode: "SYN0001",
    rawTitle: "Synthetic pasta 500 g",
    basePriceCents: 120,
    promoPriceCents: 90,
    effectiveTotalPriceCents: 90,
    originalTotalPriceCents: 120,
    effectiveUnitPrice: 1.8,
    unitPriceUnit: "eur_per_kg",
    quantity: 500,
    quantityUnit: "g",
    packCount: 1,
    totalBaseQuantity: 500,
    mechanicCode: "M002",
    paidQuantity: 1,
    receivedQuantity: 1,
    isOrganic: false,
    isWholemeal: false,
    conditions: [],
    validFrom: "2027-01-07",
    validTo: "2027-01-13",
    offerKey: "synthetic-offer-key",
  };
}

function fakeAdapter(
  overrides: Partial<SourceAdapter> & {
    collect?: (input: CollectPublicationInput) => Promise<PublicationCollection>;
  },
): SourceAdapter {
  const stores = [storeA, storeB];
  return {
    sourceId: "fake-source",
    requiredPaths: [],
    assertPublicPathAllowed: async () => undefined,
    listStores: async () => stores,
    selectStores: () => stores,
    listPublications: async (store) => [publication(store)],
    collectPublication: overrides.collect ?? (async (input) => ({
      unchanged: false,
      parserVersion: "fake-v1",
      sourceFetchMs: 1,
      offerMappingMs: 1,
      snapshot: {
        sourceItemCount: 2,
        acceptedCount: 1,
        rejectedCount: 1,
        ignoredCount: 0,
        pageCount: 1,
        contentHash: "hash",
        pages: [{ contentHash: "page", etag: null, lastModified: null }],
        offers: [offer(input)],
        errors: ["Invalid item on page 1, index 2: title: Required"],
      },
    })),
    ...overrides,
  };
}

const locations: ScanLocation[] = [{ coordinates: null, radiusKm: null, anywhere: true }];

describe("scanSource isolation", () => {
  it("keeps later stores and invalid-item quarantine visible after one store fails", async () => {
    const adapter = fakeAdapter({
      listPublications: async (store) => {
        if (store.externalId === "STORE-A") throw new Error("synthetic store failure");
        return [publication(store)];
      },
    });

    const execution = await scanSource({
      adapter,
      sourceId: "fake-source",
      locations,
      sql: null,
    });

    expect(execution.result).toMatchObject({
      sourceId: "fake-source",
      status: "scanned",
      health: "partial",
      stores: 1,
      publications: 1,
      offers: 1,
      rejected: 1,
      inserted: 0,
      seen: 0,
      unchangedPublications: 0,
    });
    expect(execution.result.errors).toEqual(
      expect.arrayContaining([
        expect.stringContaining("Store STORE-A: synthetic store failure"),
        expect.stringContaining("Invalid item on page 1"),
      ]),
    );
    expect(execution.offers).toHaveLength(1);
  });

  it("reports an all-failed source without throwing to the caller", async () => {
    const adapter = fakeAdapter({
      listStores: async () => {
        throw new Error("synthetic robots or transport failure");
      },
    });

    const execution = await scanSource({
      adapter,
      sourceId: "fake-source",
      locations,
      sql: null,
    });

    expect(execution.result.status).toBe("failed");
    expect(execution.result.health).toBe("failed");
    expect(execution.result.fatalReasons).toContain("Source fake-source scan failed unexpectedly");
    expect(execution.result.errors).toContain("synthetic robots or transport failure");
  });

  it("handles unchanged publications without remapping offers", async () => {
    const adapter = fakeAdapter({
      collect: async () => ({
        unchanged: true,
        sourceFetchMs: 1,
        offerMappingMs: 0,
        content: {
          publicationId: "stored",
          parserVersion: "fake-v1",
          contentHash: "stored-hash",
          sourceItemCount: 3,
          acceptedCount: 2,
          rejectedCount: 1,
          ignoredCount: 1,
          pageCount: 1,
          pages: [{ contentHash: "page", etag: "\"etag\"", lastModified: null }],
          verifiedAt: new Date(0),
        },
      }),
    });

    const execution = await scanSource({
      adapter,
      sourceId: "fake-source",
      locations,
      sql: null,
    });

    expect(execution.result).toMatchObject({
      status: "scanned",
      health: "partial",
      stores: 2,
      publications: 2,
      offers: 4,
      seen: 4,
      rejected: 2,
      ignored: 2,
      unchangedPublications: 2,
    });
  });
});
