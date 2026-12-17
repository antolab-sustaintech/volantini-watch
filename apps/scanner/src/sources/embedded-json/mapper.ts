import {
  calculateEffectiveUnitPrice,
  calculatePromotion,
  canonicalOfferIdentity,
  parseQuantity,
  romeCalendarDate,
  type ParsedQuantity,
} from "@volantini-watch/shared";
import type { OfferRecord } from "../../db/repository.js";
import type {
  EmbeddedJsonPriceCore,
  EmbeddedJsonPriceGroup,
  EmbeddedJsonProduct,
} from "./schemas.js";
import { embeddedJsonSourceId } from "./settings.js";

export interface EmbeddedJsonOfferMappingContext {
  publicationId: string;
  storeId: string;
  storeExternalId: string;
  fallbackValidFrom: string | null;
  fallbackValidTo: string | null;
}

type VariantKind = "currentPrice" | "loyaltyPrice";

interface PriceVariant {
  kind: VariantKind;
  loyalty: boolean;
  core: EmbeddedJsonPriceCore;
  loyaltyText: string | null;
}

function euroToCents(value: number): number {
  const cents = Math.round(value * 100);
  if (
    !Number.isFinite(value)
    || value < 0
    || !Number.isSafeInteger(cents)
    || cents < 0
  ) {
    throw new Error("Invalid source price");
  }
  return cents;
}

function epochDate(seconds: number | null | undefined): string | null {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) {
    return null;
  }
  return romeCalendarDate(new Date(seconds * 1_000));
}

function isoDate(value: string | undefined, endExclusive = false): string | null {
  if (!value) return null;
  const milliseconds = Date.parse(value);
  if (!Number.isFinite(milliseconds)) {
    throw new Error("Invalid source promotion date");
  }
  return romeCalendarDate(new Date(endExclusive ? milliseconds - 1_000 : milliseconds));
}

function selectPriceGroup(product: EmbeddedJsonProduct): EmbeddedJsonPriceGroup {
  const entries = Object.entries(product.regionsPrices);
  if (entries.length === 0) throw new Error("Missing source price");
  if (entries.length === 1 && entries[0]) return entries[0][1];
  throw new Error("Unsupported multiple regional price groups");
}

function priceVariants(group: EmbeddedJsonPriceGroup): PriceVariant[] {
  const variants: PriceVariant[] = [];
  if (group.currentPrice) {
    variants.push({
      kind: "currentPrice",
      loyalty: false,
      core: group.currentPrice,
      loyaltyText: null,
    });
  }
  if (group.loyaltyPrice) {
    variants.push({
      kind: "loyaltyPrice",
      loyalty: true,
      core: group.loyaltyPrice.price,
      loyaltyText: group.loyaltyPrice.loyaltyText?.trim() || null,
    });
  }
  if (variants.length === 0) throw new Error("Missing source price variant");
  return variants;
}

function parseMultibuy(text: string | undefined): { received: number; paid: number } | null {
  const trimmed = text?.trim();
  if (!trimmed) return null;
  const match = /^(\d+)\s*[xX×]\s*(\d+)$/.exec(trimmed);
  if (!match) return null;
  const received = Number(match[1]);
  const paid = Number(match[2]);
  if (
    !Number.isSafeInteger(received)
    || !Number.isSafeInteger(paid)
    || received <= 1
    || paid <= 0
    || received <= paid
  ) {
    throw new Error("Invalid multibuy mechanic");
  }
  return { received, paid };
}

function parsePackagingQuantity(text: string | undefined): ParsedQuantity | null {
  if (!text) return null;
  const trimmed = text.trim();
  if (!trimmed) return null;
  const parsed = parseQuantity(trimmed);
  if (parsed) return parsed;
  if (/\bal\s+pezzo\b/i.test(trimmed)) {
    return { quantity: 1, unit: "pz", packCount: 1, total: 1 };
  }
  return null;
}

function resolveValidity(
  product: EmbeddedJsonProduct,
  core: EmbeddedJsonPriceCore,
  context: EmbeddedJsonOfferMappingContext,
): { validFrom: string | null; validTo: string | null } {
  const validFrom =
    epochDate(product.storeStartDate)
    ?? isoDate(core.startDate)
    ?? context.fallbackValidFrom;
  const validTo =
    epochDate(product.storeEndDate)
    ?? isoDate(core.endDate)
    ?? isoDate(core.endDateExclusive, true)
    ?? context.fallbackValidTo;
  if (validFrom && validTo && validFrom > validTo) {
    throw new Error("Invalid source promotion date range");
  }
  return { validFrom, validTo };
}

export function embeddedJsonProductValidity(product: EmbeddedJsonProduct): {
  validFrom: string | null;
  validTo: string | null;
} {
  const dates: string[] = [];
  try {
    for (const value of [epochDate(product.storeStartDate), epochDate(product.storeEndDate)]) {
      if (value) dates.push(value);
    }
    for (const group of Object.values(product.regionsPrices)) {
      for (const core of [
        group.currentPrice,
        group.loyaltyPrice?.price,
      ]) {
        if (!core) continue;
        for (const value of [
          isoDate(core.startDate),
          isoDate(core.endDate),
          isoDate(core.endDateExclusive, true),
        ]) {
          if (value) dates.push(value);
        }
      }
    }
  } catch {
    return { validFrom: null, validTo: null };
  }
  if (dates.length === 0) return { validFrom: null, validTo: null };
  const sorted = [...dates].sort();
  return {
    validFrom: product.storeStartDate ? sorted[0] ?? null : sorted[0] ?? null,
    validTo: sorted[sorted.length - 1] ?? null,
  };
}

function buildVariantOffer(
  product: EmbeddedJsonProduct,
  variant: PriceVariant,
  context: EmbeddedJsonOfferMappingContext,
): OfferRecord {
  const currentCents = euroToCents(variant.core.price);
  const rawOldPrice = variant.core.oldPrice ?? variant.core.discount?.deletedPrice;
  const oldCents = rawOldPrice === undefined ? null : euroToCents(rawOldPrice);
  const discountText = variant.core.discount?.discountText?.trim();
  const multibuy = parseMultibuy(discountText);
  const conditions: string[] = [];
  if (variant.loyalty) {
    conditions.push(variant.loyaltyText ?? "Carta fedeltà richiesta");
  }

  let basePriceCents: number;
  let promoPriceCents: number | null;
  let mechanicCode: string;
  let paidQuantity: number;
  let freeQuantity: number;
  let receivedQuantity: number;

  if (multibuy) {
    let basePerItem: number;
    if (oldCents !== null) {
      if (oldCents % multibuy.received !== 0) {
        throw new Error("Invalid multibuy price");
      }
      basePerItem = oldCents / multibuy.received;
    } else {
      if (currentCents % multibuy.paid !== 0) {
        throw new Error("Invalid multibuy price");
      }
      basePerItem = currentCents / multibuy.paid;
    }
    if (basePerItem <= 0) throw new Error("Invalid multibuy price");
    mechanicCode = "M008";
    basePriceCents = basePerItem;
    promoPriceCents = null;
    paidQuantity = multibuy.paid;
    freeQuantity = multibuy.received - multibuy.paid;
    receivedQuantity = multibuy.received;
    if (discountText) conditions.push(discountText);
  } else if (variant.loyalty) {
    mechanicCode = "SINGLE_LOYALTY";
    if (oldCents !== null && oldCents > currentCents) {
      basePriceCents = oldCents;
      promoPriceCents = currentCents;
    } else if (oldCents !== null && oldCents < currentCents) {
      throw new Error("Invalid source old price");
    } else {
      basePriceCents = currentCents;
      promoPriceCents = currentCents;
    }
    paidQuantity = 1;
    freeQuantity = 0;
    receivedQuantity = 1;
  } else if (oldCents !== null && oldCents > currentCents) {
    mechanicCode = "SINGLE_PROMO";
    basePriceCents = oldCents;
    promoPriceCents = currentCents;
    paidQuantity = 1;
    freeQuantity = 0;
    receivedQuantity = 1;
  } else if (oldCents !== null && oldCents < currentCents) {
    throw new Error("Invalid source old price");
  } else {
    mechanicCode = "REGULAR";
    basePriceCents = currentCents;
    promoPriceCents = null;
    paidQuantity = 1;
    freeQuantity = 0;
    receivedQuantity = 1;
  }

  const promotion = calculatePromotion({
    mechanicCode,
    basePriceCents,
    promotionalPriceCents: promoPriceCents,
    paidQuantity,
    freeQuantity,
    receivedQuantity,
  });
  const brandName = product.brand?.name?.trim();
  const title = product.title.trim();
  const rawTitle = product.fullTitle?.trim()
    || (brandName ? `${brandName} ${title}` : title);
  const packagingText = variant.core.packaging?.text;
  const parsedQuantity =
    parsePackagingQuantity(packagingText)
    ?? parseQuantity(rawTitle);
  const unitQuantity = parsedQuantity
    ? {
        ...parsedQuantity,
        total:
          promotion.receivedQuantity !== null
          && promotion.receivedQuantity > 1
          && parsedQuantity.packCount !== promotion.receivedQuantity
            ? parsedQuantity.total * promotion.receivedQuantity
            : parsedQuantity.total,
      }
    : null;
  const unitPrice = promotion.canComputeUnitPrice
    ? calculateEffectiveUnitPrice(promotion.effectiveTotalCents, unitQuantity)
    : null;
  const { validFrom, validTo } = resolveValidity(product, variant.core, context);
  const productCode = String(product.erpNumber ?? product.productId).trim();
  const offerKey = canonicalOfferIdentity({
    sourceId: embeddedJsonSourceId,
    storeId: context.storeExternalId,
    productCode,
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
    sourceOfferId: `${product.productId}:${variant.kind}`,
    productCode,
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
    isOrganic: null,
    isWholemeal: null,
    conditions: [...new Set(conditions.map((value) => value.trim()).filter(Boolean))],
    validFrom,
    validTo,
    offerKey,
  };
}

export function mapEmbeddedJsonProduct(
  product: EmbeddedJsonProduct,
  context: EmbeddedJsonOfferMappingContext,
): OfferRecord[] {
  const group = selectPriceGroup(product);
  return priceVariants(group).map((variant) =>
    buildVariantOffer(product, variant, context),
  );
}
