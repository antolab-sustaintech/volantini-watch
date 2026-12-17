import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import {
  DigitalGridResponseSchema,
  parseDigitalGridResponse,
  parseStoresResponse,
} from "./schemas.js";

async function readJsonFixture(name: string): Promise<unknown> {
  const contents = await readFile(
    new URL(`../../../../../fixtures/structured-json/${name}`, import.meta.url),
    "utf8",
  );
  return JSON.parse(contents) as unknown;
}

describe("structured-json structured schemas", () => {
  it("parses store records and maps coordinates to lat/lon", async () => {
    const stores = parseStoresResponse(await readJsonFixture("stores.json"));

    expect(stores).toHaveLength(2);
    expect(stores[0]).toEqual({
      abbrev: "AAA",
      name: "ALPHA",
      description: "Negozio sintetico Alpha",
      city: "CITTÀ ESEMPIO",
      province: "AA",
      zipCode: "20000",
      lat: 45,
      lon: 9,
      closed: false,
    });
  });

  it("preserves raw offer fields needed by later normalization", async () => {
    const page = parseDigitalGridResponse(
      await readJsonFixture("offer-page.json"),
    );

    expect(page.status).toBe("OK");
    expect(page.errorCode).toBe(200);
    expect(page.itemFound).toBe(3);
    expect(page.invalidItems).toEqual([]);
    expect(page.items[2]).toMatchObject({
      id: "synthetic-aaa-003",
      code: "SYN0003",
      prezzo: 6,
      promozioni_prezzoPromo: [0],
      promozioni_codMeccanica: ["M008"],
      promozioni_paghi: [2],
      promozioni_nonPaghi: [1],
      promozioni_portiVia: [3],
      flgIntegrale: false,
      flgBiologico: false,
    });
  });

  it("quarantines an invalid item without rejecting valid page items", async () => {
    const fixture = await readJsonFixture("offer-page.json");
    const input = structuredClone(fixture) as {
      items: Array<Record<string, unknown>>;
    };
    const first = input.items[0];
    if (!first) throw new Error("Fixture must contain an item");
    delete first.code;

    const page = parseDigitalGridResponse(input);

    expect(page.items).toHaveLength(2);
    expect(page.rawItemCount).toBe(3);
    expect(page.invalidItems).toHaveLength(1);
    expect(page.invalidItems[0]?.index).toBe(0);
    expect(
      page.invalidItems[0]?.error.issues.some(
        (issue) => issue.path[0] === "code",
      ),
    ).toBe(true);
  });

  it("ignores parent/group records instead of reporting them as invalid offers", async () => {
    const fixture = await readJsonFixture("offer-page.json");
    const input = structuredClone(fixture) as { items: unknown[] };
    input.items.unshift({ id: "synthetic-parent", title: "Parent_group", related_items: [] });
    const page = parseDigitalGridResponse(input);
    expect(page.ignoredItemCount).toBe(1);
    expect(page.invalidItems).toEqual([]);
    expect(page.items).toHaveLength(3);
  });

  it("validates required page metadata", () => {
    expect(
      DigitalGridResponseSchema.safeParse({
        status: "OK",
        item_found: 0,
        items: [],
      }).success,
    ).toBe(false);
    expect(
      DigitalGridResponseSchema.safeParse({
        status: "OK",
        error_code: 200,
        item_found: 0,
        items: "not-an-array",
      }).success,
    ).toBe(false);
  });
});
