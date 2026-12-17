import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { fixturesDirectory } from "../../repo-root.js";
import { parseCategoryPage, parseOffertePage } from "./publications.js";
import { parseStoresPage } from "./stores.js";

function encodeNuxtHtml(root: unknown): string {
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
  encode(root);
  return `<!doctype html><html><body><script type="application/json" id="__NUXT_DATA__">${JSON.stringify(values)}</script></body></html>`;
}

describe("NuxtPayload Nuxt parsers", () => {
  it("parses the synthetic store catalogue", async () => {
    const html = await readFile(resolve(fixturesDirectory, "nuxt-payload/stores.html"), "utf8");
    expect(parseStoresPage(html)).toEqual([
      {
        externalId: "SYN-001",
        name: "Città Sintetica - Via Esempio 1",
        description: null,
        city: "Città Sintetica",
        province: "Lombardia",
        cap: "20000",
        lat: 45,
        lon: 9,
        isClosed: false,
      },
      {
        externalId: "SYN-002",
        name: "Città Modello - Via Modello 2",
        description: null,
        city: "Città Modello",
        province: "Lombardia",
        cap: "20001",
        lat: 45.1,
        lon: 9.1,
        isClosed: true,
      },
    ]);
  });

  it("does not treat the time-of-day open flag as permanent closure", () => {
    const baseStore = {
      storeId: "SYN-NIGHT",
      city: "Città Notturna",
      position: { lat: 45.2, lng: 9.2 },
      province: "Lombardia",
      street: "Via Notturna 3",
      zip: "20002",
      open: false,
      underRenovation: false,
    };
    const closedForNight = parseStoresPage(encodeNuxtHtml({
      data: { "options:asyncdata:stores": { stores: [baseStore] } },
    }));
    expect(closedForNight).toEqual([{
      externalId: "SYN-NIGHT",
      name: "Città Notturna - Via Notturna 3",
      description: null,
      city: "Città Notturna",
      province: "Lombardia",
      cap: "20002",
      lat: 45.2,
      lon: 9.2,
      isClosed: false,
    }]);

    const underRenovation = parseStoresPage(encodeNuxtHtml({
      data: {
        "options:asyncdata:stores": {
          stores: [{ ...baseStore, storeId: "SYN-RENOVATION", open: true, underRenovation: true }],
        },
      },
    }));
    expect(underRenovation[0]?.isClosed).toBe(true);
  });

  it("rejects malformed stores and missing payloads", () => {
    const html = encodeNuxtHtml({
      data: {
        "options:asyncdata:stores": {
          stores: [{
            storeId: "SYN-BAD",
            city: "Synthetic",
            position: { lat: 999, lng: 9 },
            province: "AA",
            street: "Via",
            zip: "20000",
            open: true,
          }],
        },
      },
    });
    expect(() => parseStoresPage(html)).toThrow(/Invalid nuxt-payload store/);
    expect(() => parseStoresPage("<html></html>")).toThrow(/Nuxt payload/);
  });

  it("discovers the active flyer publication and validity range", async () => {
    const html = await readFile(resolve(fixturesDirectory, "nuxt-payload/offerte.html"), "utf8");
    expect(parseOffertePage(html, "https://source.invalid")).toEqual([
      {
        externalId: "99000001",
        slug: "volantino-sintetico",
        title: "VOLANTINO SINTETICO",
        sourceUrl: "https://source.invalid/categorie/volantino-sintetico",
        validFrom: "2027-01-07",
        validTo: "2027-01-13",
      },
    ]);
  });

  it("returns no publications for an empty active group and rejects malformed groups", () => {
    const empty = encodeNuxtHtml({
      data: {
        "product-group-volantino-empty-{}": { products: [], total: 0 },
      },
    });
    expect(parseOffertePage(empty, "https://source.invalid")).toEqual([]);
    expect(() => parseOffertePage(encodeNuxtHtml({ data: {} }), "https://source.invalid"))
      .toThrow(/product group/);
  });

  it("parses a category page and validates its slug metadata", async () => {
    const html = await readFile(resolve(fixturesDirectory, "nuxt-payload/flyer-page-1.html"), "utf8");
    const page = parseCategoryPage(html, "volantino-sintetico");
    expect(page.total).toBe(3);
    expect(page.pages).toBe(1);
    expect(page.products).toHaveLength(3);
    expect(() => parseCategoryPage(html, "other-flyer")).toThrow(/does not match/);
  });
});
