export interface EquivalentOfferFields {
  sourceId: string;
  aliasId: string;
  outcome: "direct" | "needs_verification" | "alternative";
  productId: string | null;
  promotedFromAlternative: boolean;
  targetMet: boolean | null;
  channel: "in_store" | "online";
  basePriceCents: number;
  promoPriceCents: number | null;
  effectiveTotalPriceCents: number | null;
  unitPriceValue: number | null;
  unitPriceUnit: string | null;
  mechanicCode: string | null;
  paidQuantity: number | null;
  receivedQuantity: number | null;
  totalBaseQuantity: number | null;
  quantityUnit: string | null;
  validFrom: string | null;
  validTo: string | null;
  conditions: string[];
}

/** Store-specific rows belong to one presentation group only when all commercial facts match. */
export function equivalentOfferGroupKey(offer: EquivalentOfferFields): string {
  return JSON.stringify([
    offer.sourceId,
    offer.aliasId,
    offer.outcome,
    offer.productId,
    offer.promotedFromAlternative,
    offer.targetMet,
    offer.channel,
    offer.basePriceCents,
    offer.promoPriceCents,
    offer.effectiveTotalPriceCents,
    offer.unitPriceValue,
    offer.unitPriceUnit,
    offer.mechanicCode,
    offer.paidQuantity,
    offer.receivedQuantity,
    offer.totalBaseQuantity,
    offer.quantityUnit,
    offer.validFrom,
    offer.validTo,
    offer.conditions,
  ]);
}
