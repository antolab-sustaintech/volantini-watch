import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { fixturesDirectory } from "./repo-root.js";
import { mapStructuredJsonOffer, type OfferMappingContext } from "./sources/structured-json/mapper.js";
import {
  parseDigitalGridResponse,
  type DigitalGridItem,
} from "./sources/structured-json/index.js";

const context: OfferMappingContext = {
  publicationId: "synthetic-publication-id",
  storeAbbrev: "AAA",
  storeId: "synthetic-store-id",
  fallbackValidFrom: null,
  fallbackValidTo: null,
};
let items: DigitalGridItem[];

beforeAll(async () => {
  const json = JSON.parse(await readFile(resolve(fixturesDirectory, "structured-json/offer-page.json"), "utf8")) as unknown;
  items = parseDigitalGridResponse(json).items;
});

describe("mapStructuredJsonOffer", () => {
  it("computes flexible-size unit prices from source facts", () => {
    const small = mapStructuredJsonOffer(items[0]!, context);
    expect(small).toMatchObject({
      basePriceCents: 120,
      promoPriceCents: 90,
      effectiveTotalPriceCents: 90,
      effectiveUnitPrice: 1.8,
      unitPriceUnit: "eur_per_kg",
      quantity: 500,
      quantityUnit: "g",
      paidQuantity: 1,
      receivedQuantity: 1,
    });
    const large = mapStructuredJsonOffer(items[1]!, context);
    expect(large.effectiveUnitPrice).toBe(1.6);
    expect(large.offerKey).not.toBe(small.offerKey);
  });

  it("computes total spend and unit price across multibuy received items", () => {
    const offer = mapStructuredJsonOffer(items[2]!, context);
    expect(offer).toMatchObject({
      basePriceCents: 600,
      effectiveTotalPriceCents: 1200,
      originalTotalPriceCents: 1800,
      paidQuantity: 2,
      receivedQuantity: 3,
      effectiveUnitPrice: 4,
      unitPriceUnit: "eur_per_l",
    });
  });

  it("computes a source special price for a single item", () => {
    const offer = mapStructuredJsonOffer(
      {
        ...items[0]!,
        promozioni_codMeccanica: ["M003"],
        promozioni_codMeccanicaComplessa: ["M003"],
        promozioni_paghi: [0],
        promozioni_nonPaghi: [0],
        promozioni_portiVia: [0],
      },
      context,
    );
    expect(offer).toMatchObject({
      effectiveTotalPriceCents: 90,
      paidQuantity: 1,
      receivedQuantity: 1,
      effectiveUnitPrice: 1.8,
    });
  });

  it("leaves unknown mechanics and quantities uncomputed", () => {
    const unknown = mapStructuredJsonOffer(
      {
        ...items[0]!,
        promozioni_codMeccanica: ["UNKNOWN"],
        promozioni_codMeccanicaComplessa: ["UNKNOWN"],
        title: "Synthetic product without a quantity",
      },
      context,
    );
    expect(unknown.effectiveTotalPriceCents).toBeNull();
    expect(unknown.effectiveUnitPrice).toBeNull();
    expect(unknown.quantity).toBeNull();
  });

  it("includes store and validity in identity", () => {
    const first = mapStructuredJsonOffer(items[0]!, context);
    const otherStore = mapStructuredJsonOffer(items[0]!, { ...context, storeAbbrev: "BBB" });
    expect(otherStore.offerKey).not.toBe(first.offerKey);
  });

  it("rejects invalid source dates", () => {
    expect(() =>
      mapStructuredJsonOffer(
        { ...items[0]!, promozioni_dataInizioPromoArticolo: ["not-a-date"] },
        context,
      ),
    ).toThrow(/Invalid source promotion date/);
  });
});
