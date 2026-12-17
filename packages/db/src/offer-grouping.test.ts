import { describe, expect, it } from "vitest";
import { equivalentOfferGroupKey, type EquivalentOfferFields } from "./offer-grouping.js";

function offer(overrides: Partial<EquivalentOfferFields> = {}): EquivalentOfferFields {
  return {
    sourceId: "synthetic-source",
    aliasId: "synthetic-alias",
    outcome: "direct",
    productId: "synthetic-product",
    promotedFromAlternative: false,
    targetMet: false,
    channel: "in_store",
    basePriceCents: 399,
    promoPriceCents: 359,
    effectiveTotalPriceCents: 359,
    unitPriceValue: 3.59,
    unitPriceUnit: "eur_per_l",
    mechanicCode: "M002",
    paidQuantity: 1,
    receivedQuantity: 1,
    totalBaseQuantity: 1,
    quantityUnit: "l",
    validFrom: "2026-12-10",
    validTo: "2026-12-16",
    conditions: ["Synthetic loyalty card"],
    ...overrides,
  };
}

describe("equivalentOfferGroupKey", () => {
  it("groups the same commercial offer independent of store location", () => {
    expect(equivalentOfferGroupKey(offer())).toBe(equivalentOfferGroupKey(offer()));
  });

  it("keeps different prices, mechanics, validity, and conditions separate", () => {
    const key = equivalentOfferGroupKey(offer());
    expect(equivalentOfferGroupKey(offer({ effectiveTotalPriceCents: 349 }))).not.toBe(key);
    expect(equivalentOfferGroupKey(offer({ mechanicCode: "M003" }))).not.toBe(key);
    expect(equivalentOfferGroupKey(offer({ validTo: "2026-12-17" }))).not.toBe(key);
    expect(equivalentOfferGroupKey(offer({ conditions: [] }))).not.toBe(key);
  });
});
