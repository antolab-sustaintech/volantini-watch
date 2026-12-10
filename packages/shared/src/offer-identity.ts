import type { PromotionInput } from "./promotion.js";

export type OfferChannel = "in_store" | "online";

export interface OfferIdentityInput extends PromotionInput {
  sourceId: string;
  storeId: string | null;
  productCode: string | null;
  channel: OfferChannel;
  validFrom: string | null;
  validTo: string | null;
}

function normalizeText(value: string): string {
  return value.normalize("NFC").trim();
}

/**
 * Produces a versioned, unambiguous canonical serialization without hashing.
 * JSON array encoding preserves nulls and safely escapes delimiters in ids.
 */
export function titleVariantOfferKey(baseOfferKey: string, rawTitle: string): string {
  return `volantini-watch:offer-title:v1:${JSON.stringify([
    normalizeText(baseOfferKey),
    normalizeText(rawTitle),
  ])}`;
}

export function canonicalOfferIdentity(input: OfferIdentityInput): string {
  const fields = [
    normalizeText(input.sourceId),
    input.storeId === null ? null : normalizeText(input.storeId),
    input.productCode === null ? null : normalizeText(input.productCode),
    input.channel,
    input.basePriceCents,
    input.promotionalPriceCents,
    normalizeText(input.mechanicCode),
    input.paidQuantity,
    input.freeQuantity,
    input.receivedQuantity,
    input.validFrom === null ? null : normalizeText(input.validFrom),
    input.validTo === null ? null : normalizeText(input.validTo),
  ] as const;

  return `volantini-watch:offer:v1:${JSON.stringify(fields)}`;
}
