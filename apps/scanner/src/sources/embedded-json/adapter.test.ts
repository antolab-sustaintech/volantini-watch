import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { fixturesDirectory } from "../../repo-root.js";
import { storedContentFromSnapshot, type StoredPublicationContent } from "../../publication-content.js";
import type { SourcePublication, SourceStore } from "../contract.js";
import { EmbeddedJsonAdapter, EMBEDDED_JSON_PARSER_VERSION } from "./adapter.js";
import { parseOfferPage } from "./parsers.js";

let storeSitemap: string;
let cityStores: string;
let homeHtml: string;
let offerHtml: string;
let publication: SourcePublication;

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
      return new Response(overrides.robots ?? "User-agent: *\nAllow: /\n", { status: 200 });
    }
    if (url === "https://source.invalid/") return new Response(homeHtml, { status: 200 });
    if (url.endsWith("/s/it-IT/ricerca-negozio/sitemap.xml")) {
      return new Response(storeSitemap, { status: 200 });
    }
    if (url.endsWith("/citta-a/_payload.json")) {
      return new Response(cityStores, { status: 200 });
    }
    if (url.endsWith("/regione-a/_payload.json")) {
      return new Response('[["ShallowReactive",1],["ShallowReactive",2],{}]', { status: 200 });
    }
    if (url.startsWith("https://source.invalid/c/store/")) {
      return new Response(offerHtml, {
        status: 200,
        headers: { ETag: '"offer-etag"', "Last-Modified": "Mon, 14 Dec 2026 05:30:00 GMT" },
      });
    }
    return new Response("missing", { status: 404 });
  };
  return { fetchImpl, requests };
}

const store: SourceStore = {
  externalId: "SYN-001",
  name: "Città Sintetica",
  description: null,
  city: "Città Sintetica",
  province: "Regione Sintetica",
  cap: "20000",
  lat: 45,
  lon: 9,
  isClosed: false,
};

async function collect(input: {
  adapter: EmbeddedJsonAdapter;
  storeId?: string;
  storeExternalId?: string;
  publicationId?: string;
  existing?: StoredPublicationContent | null;
}) {
  return input.adapter.collectPublication({
    context: {
      sourceId: "embedded-json",
      store: { ...store, externalId: input.storeExternalId ?? store.externalId },
      storeId: input.storeId ?? "store-db-id",
      publication,
      publicationId: input.publicationId ?? "publication-db-id",
    },
    existing: input.existing ?? null,
    maxPages: 100,
  });
}

beforeAll(async () => {
  const directory = resolve(fixturesDirectory, "embedded-json");
  [storeSitemap, cityStores, homeHtml, offerHtml] = await Promise.all([
    readFile(`${directory}/stores-sitemap.xml`, "utf8"),
    readFile(`${directory}/city-stores.json`, "utf8"),
    readFile(`${directory}/home.html`, "utf8"),
    readFile(`${directory}/offer-page.html`, "utf8"),
  ]);
  const adapter = new EmbeddedJsonAdapter({
    baseUrl: "https://source.invalid",
    fetchImpl: fixtureFetch().fetchImpl,
    minIntervalMs: 0,
  });
  const parsed = await adapter.listPublications(store);
  const first = parsed[0];
  if (!first) throw new Error("Fixture publication missing");
  publication = first;
});

describe("EmbeddedJsonAdapter", () => {
  it("lists stores from city payloads and applies explicit store selection", async () => {
    const { fetchImpl, requests } = fixtureFetch();
    const adapter = new EmbeddedJsonAdapter({
      baseUrl: "https://source.invalid",
      fetchImpl,
      minIntervalMs: 0,
      storeIds: ["SYN-001", "SYN-002", "MISSING"],
    });
    const stores = await adapter.listStores();
    expect(stores.map((item) => item.externalId)).toEqual(["SYN-001", "SYN-002"]);
    expect(stores[1]?.isClosed).toBe(true);
    expect(adapter.selectStores(stores, []).map((item) => item.externalId)).toEqual(["SYN-001"]);
    expect(adapter.selectionErrors(stores)).toEqual([
      "Store is missing or closed: SYN-002",
      "Store is missing or closed: MISSING",
    ]);
    expect(requests.filter((url) => url.endsWith("/_payload.json"))).toHaveLength(2);
  });

  it("lists publications from homepage links, fetches offer pages once, and filters", async () => {
    const { fetchImpl, requests } = fixtureFetch();
    const adapter = new EmbeddedJsonAdapter({
      baseUrl: "https://source.invalid",
      fetchImpl,
      minIntervalMs: 0,
      publicationFilters: ["offerta-sintetica", "missing"],
    });
    const publications = await adapter.listPublications(store);
    expect(publications).toEqual([
      {
        externalId: "9000001",
        slug: "offerta-sintetica",
        title: "Offerta Sintetica",
        sourceUrl: "https://source.invalid/c/store/offerta-sintetica/a9000001",
        validFrom: "2027-01-07",
        validTo: "2027-01-13",
      },
    ]);
    expect(adapter.publicationSelectionErrors(store, publications)).toEqual([
      "Publication missing was not found for SYN-001",
    ]);
    await adapter.listPublications(store);
    expect(requests.filter((url) => url.includes("/c/store/"))).toHaveLength(1);
  });

  it("maps offers per store, reuses cached publication content, and skips unchanged content", async () => {
    const { fetchImpl, requests } = fixtureFetch();
    const adapter = new EmbeddedJsonAdapter({
      baseUrl: "https://source.invalid",
      fetchImpl,
      minIntervalMs: 0,
      publicationFilters: ["offerta-sintetica"],
    });
    await adapter.listPublications(store);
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
    expect(first.snapshot.pages[0]).toEqual({
      contentHash: expect.stringMatching(/^[a-f0-9]{64}$/),
      etag: '"offer-etag"',
      lastModified: "Mon, 14 Dec 2026 05:30:00 GMT",
    });
    const offerRequestsBefore = requests.filter((url) => url.includes("/c/store/")).length;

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
    expect(requests.filter((url) => url.includes("/c/store/"))).toHaveLength(offerRequestsBefore);

    const existing: StoredPublicationContent = {
      ...storedContentFromSnapshot("publication-db-id", first.snapshot, EMBEDDED_JSON_PARSER_VERSION),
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

  it("quarantines invalid items and ignores products marked preventSelling", async () => {
    const rawProducts = parseOfferPage(offerHtml).products;
    const valid = rawProducts[0] as Record<string, unknown>;
    const customPage = [
      '<!doctype html><html><head><title>Offerta Sintetica | Sorgente Sintetica</title></head><body>',
      `<div data-grid-data="${escapeAttr(JSON.stringify(valid))}"></div>`,
      `<div data-grid-data="${escapeAttr(JSON.stringify({
        ...valid,
        productId: "bad",
        erpNumber: "BAD",
        regionsPrices: { "1": { currentPrice: { price: "not-a-number" } } },
      }))}"></div>`,
      `<div data-grid-data="${escapeAttr(JSON.stringify({
        ...valid,
        productId: "hidden",
        erpNumber: "HIDDEN",
        preventSelling: true,
      }))}"></div>`,
      "</body></html>",
    ].join("\n");
    const { fetchImpl } = fixtureFetch({
      byUrl: {
        "https://source.invalid/c/store/offerta-sintetica/a9000001": new Response(customPage, { status: 200 }),
      },
    });
    const adapter = new EmbeddedJsonAdapter({
      baseUrl: "https://source.invalid",
      fetchImpl,
      minIntervalMs: 0,
      publicationFilters: ["offerta-sintetica"],
    });
    await adapter.listPublications(store);
    const result = await collect({ adapter });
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

  it("checks robots before offer pages and stops on access-control responses", async () => {
    const { fetchImpl, requests } = fixtureFetch({
      robots: "User-agent: *\nDisallow: /c/store/",
    });
    const adapter = new EmbeddedJsonAdapter({
      baseUrl: "https://source.invalid",
      fetchImpl,
      minIntervalMs: 0,
    });
    await expect(adapter.listPublications(store)).rejects.toThrow(/disallowed by robots\.txt/);
    expect(requests.some((url) => url.includes("/c/store/"))).toBe(false);

    let homeCalls = 0;
    const blocked = fixtureFetch();
    const blockedAdapter = new EmbeddedJsonAdapter({
      baseUrl: "https://source.invalid",
      fetchImpl: async (input, init) => {
        if (String(input) === "https://source.invalid/") {
          homeCalls += 1;
          return new Response("forbidden", { status: 403 });
        }
        return blocked.fetchImpl(input, init);
      },
      minIntervalMs: 0,
      maxRetries: 3,
    });
    await expect(blockedAdapter.listPublications(store)).rejects.toMatchObject({
      name: "EmbeddedJsonHttpError",
      status: 403,
    });
    expect(homeCalls).toBe(1);
  });
});

function escapeAttr(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
