import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { fixturesDirectory } from "../../repo-root.js";
import { mapEmbeddedJsonProduct, type EmbeddedJsonOfferMappingContext } from "./mapper.js";
import { parseOfferPage } from "./parsers.js";
import { EmbeddedJsonProductSchema, type EmbeddedJsonProduct } from "./schemas.js";

const context: EmbeddedJsonOfferMappingContext = {
  publicationId: "synthetic-publication-id",
  storeId: "synthetic-store-id",
  storeExternalId: "SYN-001",
  fallbackValidFrom: "2027-01-07",
  fallbackValidTo: "2027-01-13",
};
let products: EmbeddedJsonProduct[];

beforeAll(async () => {
  const html = await readFile(resolve(fixturesDirectory, "embedded-json/offer-page.html"), "utf8");
  products = parseOfferPage(html).products.map((raw) => {
    const parsed = EmbeddedJsonProductSchema.safeParse(raw);
    if (!parsed.success) throw new Error("Fixture product is invalid");
    return parsed.data;
  });
});

describe("mapEmbeddedJsonProduct", () => {
  it("maps a regular current price with packaging quantity", () => {
    const [offer] = mapEmbeddedJsonProduct(products[0]!, context);
    expect(offer).toMatchObject({
      sourceOfferId: "900001:currentPrice",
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
      conditions: [],
      validFrom: "2027-01-07",
      validTo: "2027-01-13",
    });
  });

  it("maps a crossed-price promotion", () => {
    const [offer] = mapEmbeddedJsonProduct(products[1]!, context);
    expect(offer).toMatchObject({
      productCode: "SYN-002",
      basePriceCents: 300,
      promoPriceCents: 240,
      effectiveTotalPriceCents: 240,
      originalTotalPriceCents: 300,
      effectiveUnitPrice: 9.6,
      quantity: 250,
      unitPriceUnit: "eur_per_kg",
      mechanicCode: "SINGLE_PROMO",
    });
  });

  it("maps a loyalty price and preserves the source loyalty condition", () => {
    const [offer] = mapEmbeddedJsonProduct(products[2]!, context);
    expect(offer).toMatchObject({
      productCode: "SYN-003",
      basePriceCents: 249,
      promoPriceCents: 179,
      effectiveTotalPriceCents: 179,
      originalTotalPriceCents: 249,
      effectiveUnitPrice: 5.9667,
      unitPriceUnit: "eur_per_kg",
      quantity: 300,
      mechanicCode: "SINGLE_LOYALTY",
      conditions: ["Con carta sintetica"],
    });
  });

  it("maps 3X2 multibuy mechanics and bundle packaging without double multiplication", () => {
    const product: EmbeddedJsonProduct = {
      ...products[0]!,
      productId: "900004",
      erpNumber: "SYN-004",
      title: "Prodotto Sintetico Multibuy",
      fullTitle: "Marca Sintetica Prodotto Sintetico Multibuy",
      regionsPrices: {
        "1": {
          loyaltyPrice: {
            price: {
              price: 10.98,
              oldPrice: 16.47,
              discount: { discountText: "3X2", deletedPrice: 16.47 },
              packaging: { text: "3x 0.75 l" },
              basePrice: { text: "1 l = 4.88 €" },
            },
            loyaltyText: "Con carta sintetica",
          },
        },
      },
    };
    const [offer] = mapEmbeddedJsonProduct(product, context);
    expect(offer).toMatchObject({
      basePriceCents: 549,
      promoPriceCents: null,
      effectiveTotalPriceCents: 1098,
      originalTotalPriceCents: 1647,
      effectiveUnitPrice: 4.88,
      unitPriceUnit: "eur_per_l",
      quantity: 750,
      quantityUnit: "ml",
      packCount: 3,
      totalBaseQuantity: 2250,
      mechanicCode: "M008",
      paidQuantity: 2,
      receivedQuantity: 3,
      conditions: ["Con carta sintetica", "3X2"],
    });
  });

  it("maps explicit per-piece and per-kg packaging", () => {
    const piece: EmbeddedJsonProduct = {
      ...products[0]!,
      regionsPrices: {
        "1": {
          currentPrice: {
            price: 1.5,
            packaging: { text: "Al pezzo" },
          },
        },
      },
    };
    expect(mapEmbeddedJsonProduct(piece, context)[0]).toMatchObject({
      quantity: 1,
      quantityUnit: "pz",
      effectiveUnitPrice: 1.5,
      unitPriceUnit: "eur_per_unit",
    });
    const weight: EmbeddedJsonProduct = {
      ...products[0]!,
      regionsPrices: {
        "1": {
          currentPrice: {
            price: 2.0,
            packaging: { text: "Sfusa al kg" },
          },
        },
      },
    };
    expect(mapEmbeddedJsonProduct(weight, context)[0]).toMatchObject({
      quantity: 1_000,
      quantityUnit: "g",
      effectiveUnitPrice: 2,
      unitPriceUnit: "eur_per_kg",
    });
  });

  it("emits both regular and loyalty variants when both are present", () => {
    const product: EmbeddedJsonProduct = {
      ...products[0]!,
      regionsPrices: {
        "1": {
          currentPrice: { price: 5.49, packaging: { text: "0,75 l bottiglia" } },
          loyaltyPrice: {
            price: {
              price: 6.0,
              oldPrice: 6.0,
              packaging: { text: "0,75 l bottiglia" },
            },
            loyaltyText: "Con carta sintetica",
          },
        },
      },
    };
    const offers = mapEmbeddedJsonProduct(product, context);
    expect(offers).toHaveLength(2);
    expect(offers.map((offer) => offer.mechanicCode).sort()).toEqual([
      "REGULAR",
      "SINGLE_LOYALTY",
    ]);
  });

  it("rejects invalid prices, old prices, dates, and unsupported regional groups", () => {
    expect(() =>
      mapEmbeddedJsonProduct({
        ...products[0]!,
        regionsPrices: {
          "1": { currentPrice: { price: 1.2, oldPrice: 1.0 } },
        },
      }, context),
    ).toThrow(/Invalid source old price/);
    expect(() =>
      mapEmbeddedJsonProduct({
        ...products[0]!,
        storeStartDate: 1_800_000_000,
        storeEndDate: 1_700_000_000,
      }, context),
    ).toThrow(/Invalid source promotion date range/);
    expect(() =>
      mapEmbeddedJsonProduct({
        ...products[0]!,
        regionsPrices: {
          "1": { currentPrice: { price: 1.2 } },
          "2": { currentPrice: { price: 1.3 } },
        },
      }, context),
    ).toThrow(/multiple regional price groups/);
    expect(() =>
      mapEmbeddedJsonProduct({
        ...products[0]!,
        regionsPrices: { "1": { currentPrice: { price: 1.2, startDate: "bad-date" } } },
        storeStartDate: null,
        storeEndDate: null,
      }, context),
    ).toThrow(/Invalid source promotion date/);
  });

  it("includes store in offer identity", () => {
    const [first] = mapEmbeddedJsonProduct(products[0]!, context);
    const [otherStore] = mapEmbeddedJsonProduct(products[0]!, {
      ...context,
      storeExternalId: "SYN-002",
    });
    expect(otherStore?.offerKey).not.toBe(first?.offerKey);
  });
});
