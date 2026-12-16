import { titleVariantOfferKey } from "@volantini-watch/shared";
import { describe, expect, it } from "vitest";
import type { OfferRecord } from "./repository.js";
import { planOfferBatch } from "./offer-batch.js";

function offer(overrides: Partial<OfferRecord> = {}): OfferRecord {
  return {
    publicationId: "publication",
    storeId: "store",
    sourceOfferId: "source-offer",
    productCode: "PRODUCT",
    rawTitle: "Synthetic title",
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
    offerKey: "base-key",
    ...overrides,
  };
}

describe("planOfferBatch", () => {
  it("handles an empty batch", () => {
    expect(planOfferBatch([], [])).toEqual({
      outcomes: [],
      inserts: [],
      seenOfferKeys: [],
      scopeSelections: [],
      activeFamilies: [],
    });
  });

  it("inserts an offer once and counts a later duplicate as seen", () => {
    const plan = planOfferBatch([offer(), offer()], []);

    expect(plan.outcomes).toEqual(["inserted", "seen"]);
    expect(plan.inserts).toHaveLength(1);
    expect(plan.seenOfferKeys).toEqual(["base-key"]);
    expect(plan.scopeSelections).toHaveLength(2);
    expect(plan.activeFamilies).toEqual([
      { baseOfferKey: "base-key", activeOfferKey: "base-key" },
    ]);
  });

  it("reactivates the original title after a title variant", () => {
    const changed = offer({ rawTitle: "Synthetic changed title" });
    const plan = planOfferBatch([offer(), changed, offer()], []);
    const variantKey = titleVariantOfferKey("base-key", changed.rawTitle);

    expect(plan.outcomes).toEqual(["inserted", "inserted", "seen"]);
    expect(plan.inserts.map((item) => item.effectiveOfferKey)).toEqual([
      "base-key",
      variantKey,
    ]);
    expect(plan.inserts.map((item) => item.titleBaseOfferKey)).toEqual([null, "base-key"]);
    expect(plan.seenOfferKeys).toEqual(["base-key"]);
    expect(plan.activeFamilies).toEqual([
      { baseOfferKey: "base-key", activeOfferKey: "base-key" },
    ]);
  });

  it("keeps multiple title versions with the last one active", () => {
    const second = offer({ rawTitle: "Synthetic second title" });
    const third = offer({ rawTitle: "Synthetic third title" });
    const plan = planOfferBatch([offer(), second, third], []);

    expect(plan.outcomes).toEqual(["inserted", "inserted", "inserted"]);
    expect(plan.inserts).toHaveLength(3);
    expect(plan.activeFamilies).toEqual([{
      baseOfferKey: "base-key",
      activeOfferKey: titleVariantOfferKey("base-key", third.rawTitle),
    }]);
  });

  it("inserts and reuses a variant when the base already exists", () => {
    const changed = offer({ rawTitle: "Synthetic changed title" });
    const plan = planOfferBatch([changed, changed], [{
      id: "existing-base-id",
      offerKey: "base-key",
      rawTitle: offer().rawTitle,
    }]);
    const variantKey = titleVariantOfferKey("base-key", changed.rawTitle);

    expect(plan.outcomes).toEqual(["inserted", "seen"]);
    expect(plan.inserts.map((item) => item.effectiveOfferKey)).toEqual([variantKey]);
    expect(plan.seenOfferKeys).toEqual([variantKey]);
    expect(plan.activeFamilies).toEqual([{
      baseOfferKey: "base-key",
      activeOfferKey: variantKey,
    }]);
  });

  it("keeps offer families independent when records are interleaved", () => {
    const firstBase = offer({
      offerKey: "first-key",
      rawTitle: "Synthetic first base",
    });
    const firstChanged = offer({
      offerKey: "first-key",
      rawTitle: "Synthetic first changed",
    });
    const secondBase = offer({ offerKey: "second-key", rawTitle: "Synthetic second base" });
    const secondChanged = offer({
      offerKey: "second-key",
      rawTitle: "Synthetic second changed",
    });
    const plan = planOfferBatch([
      firstBase,
      secondBase,
      firstChanged,
      secondChanged,
      firstBase,
      secondBase,
    ], []);

    expect(plan.outcomes).toEqual([
      "inserted",
      "inserted",
      "inserted",
      "inserted",
      "seen",
      "seen",
    ]);
    expect(plan.activeFamilies).toEqual([
      { baseOfferKey: "first-key", activeOfferKey: "first-key" },
      { baseOfferKey: "second-key", activeOfferKey: "second-key" },
    ]);
  });

  it("collapses normalized-equivalent title variants by derived key", () => {
    const composed = offer({ rawTitle: "Synthetic café" });
    const decomposed = offer({ rawTitle: "Synthetic cafe\u0301" });
    const plan = planOfferBatch([composed, decomposed], [{
      id: "existing-base-id",
      offerKey: "base-key",
      rawTitle: offer().rawTitle,
    }]);

    expect(plan.outcomes).toEqual(["inserted", "seen"]);
    expect(plan.inserts).toHaveLength(1);
    expect(plan.inserts[0]?.record.rawTitle).toBe(composed.rawTitle);
    expect(plan.inserts[0]?.effectiveOfferKey).toBe(
      titleVariantOfferKey("base-key", composed.rawTitle),
    );
    expect(plan.scopeSelections.map((selection) => selection.offerKey)).toEqual([
      plan.inserts[0]?.effectiveOfferKey,
      plan.inserts[0]?.effectiveOfferKey,
    ]);
  });
});
