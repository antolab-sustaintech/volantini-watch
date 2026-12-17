export interface PromotionInput {
  mechanicCode: string;
  basePriceCents: number;
  promotionalPriceCents: number | null;
  paidQuantity: number;
  freeQuantity: number;
  receivedQuantity: number;
}

export interface PromotionResult {
  effectiveTotalCents: number | null;
  originalTotalCents: number | null;
  paidQuantity: number | null;
  receivedQuantity: number | null;
  canComputeUnitPrice: boolean;
}

function uncomputedPromotion(): PromotionResult {
  return {
    effectiveTotalCents: null,
    originalTotalCents: null,
    paidQuantity: null,
    receivedQuantity: null,
    canComputeUnitPrice: false,
  };
}

function isNonNegativeCents(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

function isValidCommonInput(input: PromotionInput): boolean {
  return (
    Number.isSafeInteger(input.basePriceCents) &&
    input.basePriceCents > 0 &&
    (input.promotionalPriceCents === null ||
      isNonNegativeCents(input.promotionalPriceCents)) &&
    Number.isSafeInteger(input.paidQuantity) &&
    Number.isSafeInteger(input.freeQuantity) &&
    Number.isSafeInteger(input.receivedQuantity)
  );
}

function computedPromotion(
  effectiveTotalCents: number,
  originalTotalCents: number,
  paidQuantity: number,
  receivedQuantity: number,
): PromotionResult {
  if (
    !isNonNegativeCents(effectiveTotalCents) ||
    !isNonNegativeCents(originalTotalCents)
  ) {
    return uncomputedPromotion();
  }

  return {
    effectiveTotalCents,
    originalTotalCents,
    paidQuantity,
    receivedQuantity,
    canComputeUnitPrice: true,
  };
}

/** Computes only explicitly supported promotion mechanics, using integer cents. */
export function calculatePromotion(input: PromotionInput): PromotionResult {
  if (!isValidCommonInput(input)) {
    return uncomputedPromotion();
  }

  switch (input.mechanicCode.trim().toUpperCase()) {
    case "M002":
    case "M003":
    case "SINGLE_PROMO":
    case "SINGLE_LOYALTY": {
      if (
        input.promotionalPriceCents === null ||
        input.paidQuantity !== 1 ||
        input.freeQuantity !== 0 ||
        input.receivedQuantity !== 1
      ) {
        return uncomputedPromotion();
      }

      return computedPromotion(
        input.promotionalPriceCents,
        input.basePriceCents,
        1,
        1,
      );
    }
    case "REGULAR": {
      if (
        input.promotionalPriceCents !== null ||
        input.paidQuantity !== 1 ||
        input.freeQuantity !== 0 ||
        input.receivedQuantity !== 1
      ) {
        return uncomputedPromotion();
      }

      return computedPromotion(
        input.basePriceCents,
        input.basePriceCents,
        1,
        1,
      );
    }
    case "M008": {
      if (
        input.paidQuantity <= 0 ||
        input.freeQuantity < 0 ||
        input.receivedQuantity !== input.paidQuantity + input.freeQuantity
      ) {
        return uncomputedPromotion();
      }

      return computedPromotion(
        input.basePriceCents * input.paidQuantity,
        input.basePriceCents * input.receivedQuantity,
        input.paidQuantity,
        input.receivedQuantity,
      );
    }
    default:
      return uncomputedPromotion();
  }
}
