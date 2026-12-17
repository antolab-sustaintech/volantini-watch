import { describe, expect, it } from "vitest";
import { calculatePromotion } from "./promotion.js";
import type { PromotionInput } from "./promotion.js";

const UNCOMPUTED = {
  effectiveTotalCents: null,
  originalTotalCents: null,
  paidQuantity: null,
  receivedQuantity: null,
  canComputeUnitPrice: false,
} as const;

function input(overrides: Partial<PromotionInput> = {}): PromotionInput {
  return {
    mechanicCode: "M002",
    basePriceCents: 129,
    promotionalPriceCents: 99,
    paidQuantity: 1,
    freeQuantity: 0,
    receivedQuantity: 1,
    ...overrides,
  };
}

describe("calculatePromotion M002", () => {
  it("uses the source promotional price for one item", () => {
    expect(calculatePromotion(input())).toEqual({
      effectiveTotalCents: 99,
      originalTotalCents: 129,
      paidQuantity: 1,
      receivedQuantity: 1,
      canComputeUnitPrice: true,
    });
  });

  it("accepts a zero promotional price without substituting the base price", () => {
    const result = calculatePromotion(input({ promotionalPriceCents: 0 }));
    expect(result.effectiveTotalCents).toBe(0);
    expect(result.originalTotalCents).toBe(129);
    expect(result.canComputeUnitPrice).toBe(true);
  });

  it("normalizes casing and surrounding whitespace in the mechanic code", () => {
    expect(calculatePromotion(input({ mechanicCode: " m002 " }))).toEqual(
      calculatePromotion(input()),
    );
  });

  it("does not infer a promotional price when none was supplied", () => {
    expect(
      calculatePromotion(input({ promotionalPriceCents: null })),
    ).toEqual(UNCOMPUTED);
  });

  it.each([
    { paidQuantity: 2 },
    { freeQuantity: 1 },
    { receivedQuantity: 2 },
  ])("rejects quantities that are not one paid and received item: %o", (quantities) => {
    expect(calculatePromotion(input(quantities))).toEqual(UNCOMPUTED);
  });
});

describe("calculatePromotion M003", () => {
  it("uses the source special price for one item", () => {
    expect(calculatePromotion(input({ mechanicCode: "M003" }))).toEqual({
      effectiveTotalCents: 99,
      originalTotalCents: 129,
      paidQuantity: 1,
      receivedQuantity: 1,
      canComputeUnitPrice: true,
    });
  });
});

describe("calculatePromotion generic single-item mechanics", () => {
  it("supports regular non-promotional prices", () => {
    expect(
      calculatePromotion(input({
        mechanicCode: "REGULAR",
        promotionalPriceCents: null,
      })),
    ).toEqual({
      effectiveTotalCents: 129,
      originalTotalCents: 129,
      paidQuantity: 1,
      receivedQuantity: 1,
      canComputeUnitPrice: true,
    });
  });

  it("rejects a promotional price on the regular mechanic", () => {
    expect(
      calculatePromotion(input({ mechanicCode: "REGULAR" })),
    ).toEqual(UNCOMPUTED);
  });

  it.each(["SINGLE_PROMO", "SINGLE_LOYALTY"])(
    "supports %s single-item prices",
    (mechanicCode) => {
      expect(calculatePromotion(input({ mechanicCode }))).toEqual({
        effectiveTotalCents: 99,
        originalTotalCents: 129,
        paidQuantity: 1,
        receivedQuantity: 1,
        canComputeUnitPrice: true,
      });
    },
  );
});

describe("calculatePromotion M008", () => {
  const multibuy = input({
    mechanicCode: "M008",
    basePriceCents: 150,
    promotionalPriceCents: null,
    paidQuantity: 2,
    freeQuantity: 1,
    receivedQuantity: 3,
  });

  it("charges only paid items and values original total at received items", () => {
    expect(calculatePromotion(multibuy)).toEqual({
      effectiveTotalCents: 300,
      originalTotalCents: 450,
      paidQuantity: 2,
      receivedQuantity: 3,
      canComputeUnitPrice: true,
    });
  });

  it("uses base price times paid quantity even if a promo field is present", () => {
    expect(
      calculatePromotion({ ...multibuy, promotionalPriceCents: 1 }),
    ).toEqual(calculatePromotion(multibuy));
  });

  it("supports an explicit paid-plus-zero-free mechanic", () => {
    expect(
      calculatePromotion({
        ...multibuy,
        paidQuantity: 2,
        freeQuantity: 0,
        receivedQuantity: 2,
      }),
    ).toEqual({
      effectiveTotalCents: 300,
      originalTotalCents: 300,
      paidQuantity: 2,
      receivedQuantity: 2,
      canComputeUnitPrice: true,
    });
  });

  it.each([
    { paidQuantity: 0 },
    { freeQuantity: -1 },
    { receivedQuantity: 2 },
    { receivedQuantity: 4 },
    { paidQuantity: 1.5, receivedQuantity: 2.5 },
  ])("rejects inconsistent multibuy quantities: %o", (quantities) => {
    expect(calculatePromotion({ ...multibuy, ...quantities })).toEqual(UNCOMPUTED);
  });

  it("rejects arithmetic that exceeds safe integer cents", () => {
    expect(
      calculatePromotion({
        ...multibuy,
        basePriceCents: Number.MAX_SAFE_INTEGER,
      }),
    ).toEqual(UNCOMPUTED);
  });
});

describe("calculatePromotion safe failures", () => {
  it("never treats an unknown mechanic as a discount", () => {
    expect(calculatePromotion(input({ mechanicCode: "M999" }))).toEqual(
      UNCOMPUTED,
    );
  });

  it.each([
    { basePriceCents: 0 },
    { basePriceCents: -1 },
    { basePriceCents: 12.5 },
    { basePriceCents: Number.NaN },
    { promotionalPriceCents: -1 },
    { promotionalPriceCents: 12.5 },
    { paidQuantity: Number.POSITIVE_INFINITY },
  ])("rejects invalid prices or quantities: %o", (overrides) => {
    expect(calculatePromotion(input(overrides))).toEqual(UNCOMPUTED);
  });
});
