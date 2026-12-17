import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { fixturesDirectory } from "../../repo-root.js";
import { storedContentFromSnapshot, type StoredPublicationContent } from "../../publication-content.js";
import type { SourcePublication, SourceStore } from "../contract.js";
import { NuxtPayloadAdapter, NUXT_PAYLOAD_PARSER_VERSION } from "./adapter.js";
import { parseOffertePage } from "./publications.js";

let storesHtml: string;
let offerteHtml: string;
let flyerHtml: string;
let publication: SourcePublication;

function encodeCategoryPage(products: unknown[]): string {
  const values: unknown[] = [["ShallowReactive", 1]];
  let next = 1;
  function encode(value: unknown): number {
    const index = next;
    next += 1;
    if (Array.isArray(value)) {
      values[index] = [];
      for (const item of value) (values[index] as unknown[]).push(encode(item));
    } else if (value !== null && typeof value === "object") {
      values[index] = {};
      for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
        (values[index] as Record<string, unknown>)[key] = encode(inner);
      }
    } else {
      values[index] = value;
    }
    return index;
  }
  encode({
    data: {
      'page-with-products-/api/product-discovery/categories/volantino-sintetico/products-{"sortBy":"price"}': {
        products,
        total: products.length,
        pages: 1,
      },
    },
  });
  return `<!doctype html><html><body><script type="application/json" id="__NUXT_DATA__">${JSON.stringify(values)}</script></body></html>`;
}

function makeProduct(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    productId: "synthetic-product",
    sku: "SYN-001",
    name: "Prodotto Sintetico",
    brand: { name: "Marca Sintetica" },
    amount: "0.5",
    volumeLabelKey: "kg",
    published: true,
    price: {
      regular: { value: 120 },
      validityStart: "2027-01-07",
      validityEnd: "2027-01-13",
    },
    ...overrides,
  };
}

function fixtureFetch(overrides: {
  robots?: string;
  byUrl?: Partial<Record<string, Response | (() => Response)>>;
} = {}) {
  const requests: string[] = [];
  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input);
    requests.push(url);
    const override = overrides.byUrl?.[url];
    if (override) return typeof override === "function" ? override() : override;
    if (url.endsWith("/robots.txt")) {
      const robots = overrides.robots ?? "User-agent: *\nAllow: /\n";
      return new Response(robots, {
        status: robots === "not found" ? 404 : 200,
        headers: { "content-type": "text/plain" },
      });
    }
    if (url.endsWith("/punti-vendita")) return new Response(storesHtml, { status: 200 });
    if (url.endsWith("/offerte")) return new Response(offerteHtml, { status: 200 });
    if (url.includes("/categorie/volantino-sintetico")) {
      return new Response(flyerHtml, { status: 200 });
    }
    return new Response("missing", { status: 404 });
  };
  return { fetchImpl, requests };
}

async function collect(input: {
  adapter: NuxtPayloadAdapter;
  storeId?: string;
  storeExternalId?: string;
  publicationId?: string;
  existing?: StoredPublicationContent | null;
}) {
  const store: SourceStore = {
    externalId: input.storeExternalId ?? "SYN-001",
    name: "Città Sintetica",
    description: null,
    city: "Città Sintetica",
    province: "Lombardia",
    cap: "20000",
    lat: 45,
    lon: 9,
    isClosed: false,
  };
  return input.adapter.collectPublication({
    context: {
      sourceId: "nuxt-payload",
      store,
      storeId: input.storeId ?? "store-db-id",
      publication,
      publicationId: input.publicationId ?? "publication-db-id",
    },
    existing: input.existing ?? null,
    maxPages: 100,
  });
}

beforeAll(async () => {
  const directory = resolve(fixturesDirectory, "nuxt-payload");
  [storesHtml, offerteHtml, flyerHtml] = await Promise.all([
    readFile(`${directory}/stores.html`, "utf8"),
    readFile(`${directory}/offerte.html`, "utf8"),
    readFile(`${directory}/flyer-page-1.html`, "utf8"),
  ]);
  const parsed = parseOffertePage(offerteHtml, "https://source.invalid")[0];
  if (!parsed) throw new Error("Fixture publication missing");
  publication = parsed;
});

describe("NuxtPayloadAdapter", () => {
  it("lists stores, applies explicit overrides, and drops closed stores", async () => {
    const { fetchImpl } = fixtureFetch();
    const adapter = new NuxtPayloadAdapter({
      baseUrl: "https://source.invalid",
      fetchImpl,
      minIntervalMs: 0,
      storeIds: ["SYN-001", "SYN-002", "MISSING"],
    });
    const stores = await adapter.listStores();
    expect(stores).toHaveLength(2);
    expect(stores[1]?.isClosed).toBe(true);
    expect(adapter.selectStores(stores, []).map((store) => store.externalId)).toEqual(["SYN-001"]);
    expect(adapter.selectionErrors(stores)).toEqual([
      "Store is missing or closed: SYN-002",
      "Store is missing or closed: MISSING",
    ]);

    const geoAdapter = new NuxtPayloadAdapter({
      baseUrl: "https://source.invalid",
      fetchImpl,
      minIntervalMs: 0,
    });
    const anywhere = [{ coordinates: null, radiusKm: null, anywhere: true }];
    expect(geoAdapter.selectStores(stores, anywhere).map((store) => store.externalId)).toEqual(["SYN-001"]);
  });

  it("lists and filters publications from the public offers page", async () => {
    const { fetchImpl, requests } = fixtureFetch();
    const adapter = new NuxtPayloadAdapter({
      baseUrl: "https://source.invalid",
      fetchImpl,
      minIntervalMs: 0,
      publicationFilters: ["volantino-sintetico", "missing"],
    });
    const store = (await adapter.listStores())[0]!;
    await adapter.listPublications(store);
    const publications = await adapter.listPublications(store);
    expect(publications).toEqual([publication]);
    expect(adapter.publicationSelectionErrors(store, publications)).toEqual([
      "Publication missing was not found for SYN-001",
    ]);
    expect(requests.filter((url) => url.endsWith("/offerte"))).toHaveLength(1);
  });

  it("maps offers, caches publication content across stores, and skips unchanged content", async () => {
    const { fetchImpl, requests } = fixtureFetch();
    const adapter = new NuxtPayloadAdapter({
      baseUrl: "https://source.invalid",
      fetchImpl,
      minIntervalMs: 0,
    });
    const first = await collect({ adapter });
    expect(first.unchanged).toBe(false);
    if (first.unchanged) throw new Error("Expected changed publication");
    expect(first.snapshot).toMatchObject({
      sourceItemCount: 3,
      acceptedCount: 3,
      rejectedCount: 0,
      ignoredCount: 0,
      pageCount: 1,
    });
    expect(first.snapshot.offers).toHaveLength(3);
    expect(first.snapshot.offers[0]?.storeId).toBe("store-db-id");
    expect(first.snapshot.pages[0]?.etag).toBeNull();
    expect(first.snapshot.pages[0]?.contentHash).toMatch(/^[a-f0-9]{64}$/);

    const secondStore = await collect({
      adapter,
      storeId: "store-db-id-2",
      storeExternalId: "SYN-002",
      publicationId: "publication-db-id-2",
    });
    expect(secondStore.unchanged).toBe(false);
    if (secondStore.unchanged) throw new Error("Expected changed publication");
    expect(secondStore.snapshot.offers[0]?.storeId).toBe("store-db-id-2");
    expect(secondStore.snapshot.offers[0]?.offerKey).not.toBe(first.snapshot.offers[0]?.offerKey);
    expect(requests.filter((url) => url.includes("/categorie/volantino-sintetico"))).toHaveLength(1);

    const existing: StoredPublicationContent = {
      ...storedContentFromSnapshot("publication-db-id", first.snapshot, NUXT_PAYLOAD_PARSER_VERSION),
      verifiedAt: new Date(0),
    };
    const unchanged = await collect({ adapter, existing });
    expect(unchanged).toEqual({
      unchanged: true,
      content: existing,
      sourceFetchMs: expect.any(Number),
      offerMappingMs: 0,
    });
  });

  it("quarantines invalid items and ignores unpublished records", async () => {
    const { fetchImpl } = fixtureFetch();
    // Replace the category response with one valid, one invalid, one unpublished product.
    const page = encodeCategoryPage([
      makeProduct(),
      makeProduct({
        productId: "bad-product",
        sku: "BAD-001",
        price: { regular: { value: "not-a-number" } },
      }),
      makeProduct({ productId: "hidden", sku: "HIDDEN-1", published: false }),
    ]);
    const customFetch: typeof fetch = async (input) => {
      if (String(input).includes("/categorie/volantino-sintetico")) {
        return new Response(page, { status: 200 });
      }
      return fetchImpl(input);
    };
    const customAdapter = new NuxtPayloadAdapter({
      baseUrl: "https://source.invalid",
      fetchImpl: customFetch,
      minIntervalMs: 0,
    });
    const result = await collect({ adapter: customAdapter });
    expect(result.unchanged).toBe(false);
    if (result.unchanged) throw new Error("Expected changed publication");
    expect(result.snapshot).toMatchObject({
      sourceItemCount: 3,
      acceptedCount: 1,
      rejectedCount: 1,
      ignoredCount: 1,
    });
    expect(result.snapshot.errors[0]).toMatch(/Invalid item on page 1, index 2/);
  });

  it("checks robots before category requests and stops when disallowed", async () => {
    const { fetchImpl, requests } = fixtureFetch({ robots: "User-agent: *\nDisallow: /categorie" });
    const adapter = new NuxtPayloadAdapter({
      baseUrl: "https://source.invalid",
      fetchImpl,
      minIntervalMs: 0,
    });
    await expect(collect({ adapter })).rejects.toThrow(/disallowed by robots\.txt/);
    expect(requests.some((url) => url.includes("/categorie/"))).toBe(false);
    expect(requests.some((url) => url.endsWith("/robots.txt"))).toBe(true);
  });

  it("stops on an access-control response before making another request", async () => {
    let offerteCalls = 0;
    const { fetchImpl } = fixtureFetch();
    const adapter = new NuxtPayloadAdapter({
      baseUrl: "https://source.invalid",
      fetchImpl: async (input, init) => {
        if (String(input).endsWith("/offerte")) {
          offerteCalls += 1;
          return new Response("forbidden", { status: 403 });
        }
        return fetchImpl(input, init);
      },
      minIntervalMs: 0,
      maxRetries: 3,
    });
    await expect(adapter.listPublications((await adapter.listStores())[0]!))
      .rejects.toMatchObject({ name: "NuxtPayloadHttpError", status: 403 });
    expect(offerteCalls).toBe(1);
  });
});
