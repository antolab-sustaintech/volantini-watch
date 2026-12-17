import {
  calculateEffectiveUnitPrice,
  calculatePromotion,
  canonicalOfferIdentity,
  parseQuantity,
  quantityFromAmount,
  type ParsedQuantity,
} from "@volantini-watch/shared";
import type { OfferRecord } from "../../db/repository.js";
import type { NuxtPayloadProduct } from "./schemas.js";
import { nuxtPayloadSourceId } from "./settings.js";

export interface NuxtPayloadOfferMappingContext {
  publicationId: string;
  storeId: string;
  storeExternalId: string;
  fallbackValidFrom: string | null;
  fallbackValidTo: string | null;
}

function cents(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error("Invalid source price");
  }
  return value;
}

function resolveDate(value: string | undefined, fallback: string | null): string | null {
  if (value === undefined || value.trim() === "") return fallback;
  const match = /^(\d{4}-\d{2}-\d{2})(?:T|$)/.exec(value.trim());
  if (!match?.[1] || !Number.isFinite(Date.parse(`${match[1]}T00:00:00Z`))) {
    throw new Error("Invalid source promotion date");
  }
  return match[1];
}

function quantityForReceivedItems(
  quantity: ParsedQuantity,
  receivedItems: number,
): ParsedQuantity {
  return { ...quantity, total: quantity.total * receivedItems };
}

function loyaltyConditions(product: NuxtPayloadProduct): string[] {
  const labels = new Set<string>();
  for (const path of product.parentCategories ?? []) {
    for (const category of path) {
      if (
        /card|fedelt|carta\s+(?:fedelt|sintetica)/i.test(category.name)
        || /card|fedelt|carta-sintetica/i.test(category.slug)
      ) {
        labels.add(category.name);
      }
    }
  }
  return [...labels];
}

function structuredQuantity(product: NuxtPayloadProduct): ParsedQuantity | null {
  if (product.amount === undefined || !product.volumeLabelKey) return null;
  return quantityFromAmount(product.amount, product.volumeLabelKey);
}

export function mapNuxtPayloadProduct(
  product: NuxtPayloadProduct,
  context: NuxtPayloadOfferMappingContext,
): OfferRecord {
  const regularValue = cents(product.price.regular.value);
  const crossed = product.price.crossed === undefined
    ? null
    : cents(product.price.crossed);
  const loyaltyValue = product.price.loyalty === undefined
    ? null
    : cents(product.price.loyalty.value);
  const regularTags = product.price.regular.tags ?? [];
  const unknownMechanic = product.price.regular.promotionType !== undefined
    || product.price.regular.promotionQuantity !== undefined
    || product.price.regular.standardizedPromotionQuantity !== undefined
    || regularTags.includes("pt-multi")
    || (product.bundleInfo?.trim() ?? "").length > 0;

  const conditions = loyaltyConditions(product);
  let basePriceCents: number;
  let promoPriceCents: number | null;
  let mechanicCode: string;
  let computableMechanic = true;
  if (unknownMechanic) {
    basePriceCents = crossed ?? regularValue;
    promoPriceCents = loyaltyValue ?? (crossed === null ? null : regularValue);
    mechanicCode = "UNKNOWN";
    computableMechanic = false;
  } else if (loyaltyValue !== null) {
    if (conditions.length === 0) conditions.push("Carta fedeltà richiesta");
    basePriceCents = crossed !== null && crossed > regularValue ? crossed : regularValue;
    promoPriceCents = loyaltyValue;
    mechanicCode = "SINGLE_LOYALTY";
  } else if (crossed !== null) {
    if (crossed > regularValue) {
      basePriceCents = crossed;
      promoPriceCents = regularValue;
      mechanicCode = "SINGLE_PROMO";
    } else if (crossed === regularValue) {
      basePriceCents = regularValue;
      promoPriceCents = null;
      mechanicCode = "REGULAR";
    } else {
      throw new Error("Invalid crossed price");
    }
  } else {
    basePriceCents = regularValue;
    promoPriceCents = null;
    mechanicCode = "REGULAR";
  }

  const paidQuantity = computableMechanic ? 1 : 0;
  const freeQuantity = 0;
  const receivedQuantity = computableMechanic ? 1 : 0;
  const promotion = calculatePromotion({
    mechanicCode,
    basePriceCents,
    promotionalPriceCents: promoPriceCents,
    paidQuantity,
    freeQuantity,
    receivedQuantity,
  });
  const brand = product.brand?.name?.trim();
  const rawTitle = brand ? `${brand} ${product.name}` : product.name;
  const parsedQuantity = structuredQuantity(product) ?? parseQuantity(rawTitle);
  const unitPrice = promotion.canComputeUnitPrice
    ? calculateEffectiveUnitPrice(
        promotion.effectiveTotalCents,
        parsedQuantity
          ? quantityForReceivedItems(parsedQuantity, promotion.receivedQuantity ?? 1)
          : null,
      )
    : null;
  const validFrom = resolveDate(product.price.validityStart, context.fallbackValidFrom);
  const validTo = resolveDate(product.price.validityEnd, context.fallbackValidTo);
  const offerKey = canonicalOfferIdentity({
    sourceId: nuxtPayloadSourceId,
    storeId: context.storeExternalId,
    productCode: product.sku,
    channel: "in_store",
    basePriceCents,
    promotionalPriceCents: promoPriceCents,
    mechanicCode,
    paidQuantity,
    freeQuantity,
    receivedQuantity,
    validFrom,
    validTo,
  });

  return {
    publicationId: context.publicationId,
    storeId: context.storeId,
    sourceOfferId: product.productId,
    productCode: product.sku,
    rawTitle,
    basePriceCents,
    promoPriceCents,
    effectiveTotalPriceCents: promotion.effectiveTotalCents,
    originalTotalPriceCents: promotion.originalTotalCents,
    effectiveUnitPrice: unitPrice?.value ?? null,
    unitPriceUnit: unitPrice?.unit ?? null,
    quantity: parsedQuantity?.quantity ?? null,
    quantityUnit: parsedQuantity?.unit ?? null,
    packCount: parsedQuantity?.packCount ?? null,
    totalBaseQuantity: parsedQuantity?.total ?? null,
    mechanicCode,
    paidQuantity: promotion.paidQuantity,
    receivedQuantity: promotion.receivedQuantity,
    isOrganic: product.isOrganic ?? null,
    isWholemeal: product.isWholemeal ?? null,
    conditions,
    validFrom,
    validTo,
    offerKey,
  };
}
