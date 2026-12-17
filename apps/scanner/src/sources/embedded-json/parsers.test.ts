import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { fixturesDirectory } from "../../repo-root.js";
import {
  parseCityStores,
  parseHomePublicationLinks,
  parseOfferPage,
  parseStoreSitemap,
} from "./parsers.js";

async function fixture(name: string): Promise<string> {
  return readFile(resolve(fixturesDirectory, "embedded-json", name), "utf8");
}

describe("embedded-json parsers", () => {
  it("parses the public store sitemap and city store payload", async () => {
    const sitemap = parseStoreSitemap(
      await fixture("stores-sitemap.xml"),
      "https://source.invalid",
    );
    expect(sitemap).toEqual([
      {
        slug: "citta-a",
        payloadPath: "/s/it-IT/ricerca-negozio/citta-a/_payload.json",
      },
      {
        slug: "regione-a",
        payloadPath: "/s/it-IT/ricerca-negozio/regione-a/_payload.json",
      },
    ]);
    const payload = JSON.parse(await fixture("city-stores.json")) as unknown;
    expect(parseCityStores(payload)).toEqual([
      {
        externalId: "SYN-001",
        name: "Città Sintetica - Via Esempio, 1",
        description: null,
        city: "Città Sintetica",
        province: "Regione Sintetica",
        cap: "20000",
        lat: 45,
        lon: 9,
        isClosed: false,
      },
      {
        externalId: "SYN-002",
        name: "Città Modello - Via Modello, 2",
        description: null,
        city: "Città Modello",
        province: "Regione Modello",
        cap: "20001",
        lat: 45.1,
        lon: 9.1,
        isClosed: true,
      },
    ]);
  });

  it("returns no stores for a payload without store records and rejects malformed stores", () => {
    expect(parseCityStores([["ShallowReactive", 1], {}])).toEqual([]);
    // Store arrays are referenced by index in devalue payloads.
    const payload: unknown[] = [["ShallowReactive", 1]];
    const refs: Record<number, unknown> = {
      1: ["ShallowReactive", 2],
      2: { stores: 3 },
      3: [4],
      4: {
        objectNumber: 5,
        objectType: 6,
        storeName: 7,
        address: 8,
        status: 10,
      },
      5: "SYN-BAD",
      6: "STORE",
      7: "Synthetic",
      8: { city: 7, zip: 9, state: 7, longitude: 11, latitude: 12 },
      9: "20000",
      10: { name: 6 },
      11: 999,
      12: 45,
    };
    for (const [index, value] of Object.entries(refs)) payload[Number(index)] = value;
    expect(() => parseCityStores(payload)).toThrow(/Invalid embedded-json store/);
  });

  it("parses homepage publication links and offer page product JSON", async () => {
    const links = parseHomePublicationLinks(
      await fixture("home.html"),
      "https://source.invalid",
    );
    expect(links).toEqual([
      {
        externalId: "9000001",
        slug: "offerta-sintetica",
        sourceUrl: "https://source.invalid/c/store/offerta-sintetica/a9000001",
        title: "Offerta Sintetica",
      },
      {
        externalId: "9000002",
        slug: "altra-offerta",
        sourceUrl: "https://source.invalid/c/store/altra-offerta/a9000002",
        title: "Altra Offerta",
      },
    ]);
    const page = parseOfferPage(await fixture("offer-page.html"));
    expect(page.title).toBe("Offerta Sintetica");
    expect(page.products).toHaveLength(3);
  });

  it("rejects pages without embedded product data or malformed JSON", () => {
    expect(() => parseOfferPage("<html><title>Empty</title></html>")).toThrow(/no embedded product data/);
    expect(() =>
      parseOfferPage('<html><div data-grid-data="not-json"></div></html>'),
    ).toThrow(/Embedded product data/);
  });
});
