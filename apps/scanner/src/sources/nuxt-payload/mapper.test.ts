import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { fixturesDirectory } from "../../repo-root.js";
import { mapNuxtPayloadProduct, type NuxtPayloadOfferMappingContext } from "./mapper.js";
import { parseCategoryPage } from "./publications.js";
import { NuxtPayloadProductSchema, type NuxtPayloadProduct } from "./schemas.js";

const context: NuxtPayloadOfferMappingContext = {
  publicationId: "synthetic-publication-id",
  storeId: "synthetic-store-id",
  storeExternalId: "SYN-001",
  fallbackValidFrom: "2027-01-07",
  fallbackValidTo: "2027-01-13",
};
let products: NuxtPayloadProduct[];

beforeAll(async () => {
  const html = await readFile(resolve(fixturesDirectory, "nuxt-payload/flyer-page-1.html"), "utf8");
  const page = parseCategoryPage(html, "volantino-sintetico");
  products = page.products.map((raw) => {
    const parsed = NuxtPayloadProductSchema.safeParse(raw);
    if (!parsed.success) throw new Error("Fixture product is invalid");
    return parsed.data;
  });
});

describe("mapNuxtPayloadProduct", () => {
  it("maps a regular flyer price with structured weight and unit price", () => {
    const offer = mapNuxtPayloadProduct(products[0]!, context);
    expect(offer).toMatchObject({
      sourceOfferId: "synthetic-product-1",
      productCode: "SYN-001",
      rawTitle: "Marca Sintetica Prodotto Sintetico Pasta",
      basePriceCents: 120,
      promoPriceCents: null,
      effectiveTotalPriceCents: 120,
      originalTotalPriceCents: 120,
      effectiveUnitPrice: 2.4,
      unitPriceUnit: "eur_per_kg",
      quantity: 500,
      quantityUnit: "g",
      packCount: 1,
      totalBaseQuantity: 500,
      mechanicCode: "REGULAR",
      paidQuantity: 1,
      receivedQuantity: 1,
      isOrganic: null,
      isWholemeal: null,
      conditions: [],
      validFrom: "2027-01-07",
      validTo: "2027-01-13",
    });
  });

  it("maps a crossed-price promotion", () => {
    const offer = mapNuxtPayloadProduct(products[1]!, context);
    expect(offer).toMatchObject({
      productCode: "SYN-002",
      basePriceCents: 300,
      promoPriceCents: 240,
      effectiveTotalPriceCents: 240,
      originalTotalPriceCents: 300,
      effectiveUnitPrice: 9.6,
      unitPriceUnit: "eur_per_kg",
      quantity: 250,
      quantityUnit: "g",
      mechanicCode: "SINGLE_PROMO",
      paidQuantity: 1,
      receivedQuantity: 1,
    });
  });

  it("maps a loyalty price and preserves the loyalty condition", () => {
    const offer = mapNuxtPayloadProduct(products[2]!, context);
    expect(offer).toMatchObject({
      productCode: "SYN-003",
      basePriceCents: 599,
      promoPriceCents: 499,
      effectiveTotalPriceCents: 499,
      originalTotalPriceCents: 599,
      effectiveUnitPrice: 3.3267,
      unitPriceUnit: "eur_per_l",
      quantity: 1_500,
      quantityUnit: "ml",
      mechanicCode: "SINGLE_LOYALTY",
      conditions: ["SOLO CON CARTA SINTETICA"],
    });
  });

  it("keeps unknown source mechanics uncomputed while preserving prices and quantity", () => {
    const input: NuxtPayloadProduct = {
      ...products[0]!,
      amount: "1",
      volumeLabelKey: "kg",
      price: {
        ...products[0]!.price,
        crossed: 349,
        discountPercentage: -71,
        regular: {
          value: 99,
          perStandardizedQuantity: 99,
          promotionType: "FROM",
          promotionQuantity: 0.001,
          standardizedPromotionQuantity: 1,
          tags: ["pt-aktion", "pt-multi"],
        },
      },
    };
    const offer = mapNuxtPayloadProduct(input, context);
    expect(offer).toMatchObject({
      basePriceCents: 349,
      promoPriceCents: 99,
      effectiveTotalPriceCents: null,
      originalTotalPriceCents: null,
      effectiveUnitPrice: null,
      unitPriceUnit: null,
      quantity: 1_000,
      quantityUnit: "g",
      mechanicCode: "UNKNOWN",
      paidQuantity: null,
      receivedQuantity: null,
    });
  });

  it("falls back to the title quantity when structured amount is absent", () => {
    const offer = mapNuxtPayloadProduct({
      ...products[0]!,
      amount: undefined,
      volumeLabelKey: undefined,
      name: "Prodotto Sintetico 500 g",
    }, context);
    expect(offer).toMatchObject({
      quantity: 500,
      quantityUnit: "g",
      totalBaseQuantity: 500,
      effectiveUnitPrice: 2.4,
    });
  });

  it("rejects invalid dates and crossed prices", () => {
    expect(() =>
      mapNuxtPayloadProduct({
        ...products[0]!,
        price: { ...products[0]!.price, validityStart: "not-a-date" },
      }, context),
    ).toThrow(/Invalid source promotion date/);
    expect(() =>
      mapNuxtPayloadProduct({
        ...products[1]!,
        price: { ...products[1]!.price, crossed: 100 },
      }, context),
    ).toThrow(/Invalid crossed price/);
  });

  it("includes store and validity in offer identity", () => {
    const first = mapNuxtPayloadProduct(products[0]!, context);
    const otherStore = mapNuxtPayloadProduct(products[0]!, {
      ...context,
      storeExternalId: "SYN-002",
    });
    expect(otherStore.offerKey).not.toBe(first.offerKey);
  });
});
