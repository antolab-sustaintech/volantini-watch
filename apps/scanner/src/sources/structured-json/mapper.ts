import {
  calculateEffectiveUnitPrice,
  calculatePromotion,
  canonicalOfferIdentity,
  parseQuantity,
  type ParsedQuantity,
} from "@volantini-watch/shared";
import type { OfferRecord } from "../../db/repository.js";
import type { DigitalGridItem } from "./schemas.js";
import { structuredJsonSourceId } from "./settings.js";

function first(values: string[]): string | null {
  const value = values[0]?.trim();
  return value || null;
}

function firstNumber(values: number[]): number | null {
  return values[0] ?? null;
}

function cents(value: number): number {
  const result = Math.round(value * 100);
  if (!Number.isSafeInteger(result) || result < 0) {
    throw new Error("Invalid source price");
  }
  return result;
}

function isoDate(value: string | null): string | null {
  if (!value) return null;
  const match = /^(\d{4}-\d{2}-\d{2})(?:T|$)/.exec(value);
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

export interface OfferMappingContext {
  publicationId: string;
  storeAbbrev: string;
  storeId: string;
  fallbackValidFrom: string | null;
  fallbackValidTo: string | null;
}

export function mapStructuredJsonOffer(
  item: DigitalGridItem,
  context: OfferMappingContext,
): OfferRecord {
  const basePriceCents = cents(item.prezzo);
  const rawPromoPrice = firstNumber(item.promozioni_prezzoPromo);
  const promoPriceCents = rawPromoPrice !== null && rawPromoPrice > 0 ? cents(rawPromoPrice) : null;
  const mechanicCode =
    first(item.promozioni_codMeccanicaComplessa) ??
    first(item.promozioni_codMeccanica) ??
    "UNKNOWN";
  const normalizedMechanic = mechanicCode.trim().toUpperCase();
  const rawPaid = firstNumber(item.promozioni_paghi) ?? 0;
  const freeQuantity = firstNumber(item.promozioni_nonPaghi) ?? 0;
  const singleItemMechanic = normalizedMechanic === "M002" || normalizedMechanic === "M003";
  const paidQuantity = singleItemMechanic && rawPaid === 0 ? 1 : rawPaid;
  const rawReceived = firstNumber(item.promozioni_portiVia) ?? 0;
  const receivedQuantity =
    singleItemMechanic && rawReceived === 0
      ? 1
      : rawReceived || paidQuantity + freeQuantity;
  const promotion = calculatePromotion({
    mechanicCode: normalizedMechanic,
    basePriceCents,
    promotionalPriceCents: promoPriceCents,
    paidQuantity,
    freeQuantity,
    receivedQuantity,
  });
  const parsedQuantity = parseQuantity(item.title);
  const unitPrice = promotion.canComputeUnitPrice
    ? calculateEffectiveUnitPrice(
        promotion.effectiveTotalCents,
        parsedQuantity
          ? quantityForReceivedItems(parsedQuantity, promotion.receivedQuantity ?? 1)
          : null,
      )
    : null;
  const validFrom = isoDate(first(item.promozioni_dataInizioPromoArticolo)) ?? context.fallbackValidFrom;
  const validTo = isoDate(first(item.promozioni_dataFinePromoArticolo)) ?? context.fallbackValidTo;
  const condition = first(item.promozioni_desMeccanica);
  const conditions = condition ? [condition] : [];
  const offerKey = canonicalOfferIdentity({
    sourceId: structuredJsonSourceId,
    storeId: context.storeAbbrev,
    productCode: item.code,
    channel: "in_store",
    basePriceCents,
    promotionalPriceCents: promoPriceCents,
    mechanicCode: normalizedMechanic,
    paidQuantity,
    freeQuantity,
    receivedQuantity,
    validFrom,
    validTo,
  });

  return {
    publicationId: context.publicationId,
    storeId: context.storeId,
    sourceOfferId: item.id,
    productCode: item.code,
    rawTitle: item.title,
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
    mechanicCode: normalizedMechanic,
    paidQuantity: promotion.paidQuantity,
    receivedQuantity: promotion.receivedQuantity,
    isOrganic: item.flgBiologico,
    isWholemeal: item.flgIntegrale,
    conditions,
    validFrom,
    validTo,
    offerKey,
  };
}
