export type QuantityUnit = "g" | "ml" | "pz" | "lavaggi";

export interface ParsedQuantity {
  /** Quantity in one package, expressed in the base unit. */
  quantity: number;
  unit: QuantityUnit;
  packCount: number;
  /** Quantity across all packages, expressed in the base unit. */
  total: number;
}

interface UnitConversion {
  unit: QuantityUnit;
  multiplier: number;
}

const UNIT_CONVERSIONS: Readonly<Record<string, UnitConversion>> = {
  g: { unit: "g", multiplier: 1 },
  kg: { unit: "g", multiplier: 1_000 },
  ml: { unit: "ml", multiplier: 1 },
  l: { unit: "ml", multiplier: 1_000 },
  lt: { unit: "ml", multiplier: 1_000 },
  pz: { unit: "pz", multiplier: 1 },
  st: { unit: "pz", multiplier: 1 },
  lavaggi: { unit: "lavaggi", multiplier: 1 },
  lavaggio: { unit: "lavaggi", multiplier: 1 },
  wg: { unit: "lavaggi", multiplier: 1 },
};

/**
 * Converts a source-provided structured quantity (for example amount=0.5,
 * unit=kg) into the shared base-unit representation without guessing.
 */
export function quantityFromAmount(
  amount: string | number,
  unit: string,
  packCount = 1,
): ParsedQuantity | null {
  const conversion = UNIT_CONVERSIONS[unit.trim().toLowerCase()];
  if (conversion === undefined) return null;
  const raw = typeof amount === "number" ? String(amount) : amount.trim();
  if (!/^\d+(?:[.,]\d+)?$/.test(raw)) return null;
  const parsedQuantity = parsePositiveNumber(raw);
  if (
    parsedQuantity === null ||
    !Number.isSafeInteger(packCount) ||
    packCount <= 0
  ) {
    return null;
  }
  const quantity = Number((parsedQuantity * conversion.multiplier).toFixed(6));
  const total = Number((quantity * packCount).toFixed(6));
  if (
    !Number.isFinite(quantity) ||
    !Number.isFinite(total) ||
    quantity <= 0 ||
    quantity > Number.MAX_SAFE_INTEGER ||
    total > Number.MAX_SAFE_INTEGER
  ) {
    return null;
  }
  return { quantity, unit: conversion.unit, packCount, total };
}

const QUANTITY_PATTERN =
  /(?<![\p{L}\p{N}.,'+-])(?:(\d+)\s*[x×]\s*)?(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|pz|lavaggi|lavaggio)\b/giu;

function parsePositiveNumber(value: string): number | null {
  const parsed = Number(value.replace(",", "."));
  return Number.isFinite(parsed) && parsed > 0 && parsed <= Number.MAX_SAFE_INTEGER
    ? parsed
    : null;
}

function hasUnsupportedPackContext(title: string, match: RegExpExecArray): boolean {
  const matchIndex = match.index;
  const before = title.slice(0, matchIndex);
  const after = title.slice(matchIndex + match[0].length);

  return (
    /[+-]\s*$/.test(before) ||
    /\d+\s*(?:x|×|\*)\s*$/iu.test(before) ||
    /^\s*(?:x|×|\*)\s*\d+/iu.test(after) ||
    /\d+\s+(?:confezioni|conf\.?|pezzi)\s+(?:da|di)\s*$/iu.test(before)
  );
}

/**
 * Extracts one unambiguous quantity from an Italian product title.
 * Quantities and totals are normalized to grams, millilitres, pieces or washes.
 */
export function parseQuantity(title: string): ParsedQuantity | null {
  const matches = [...title.matchAll(QUANTITY_PATTERN)];
  if (matches.length === 0) {
    const perUnitMatches = [...title.matchAll(/\bal\s+(kg|l)\b/giu)];
    if (perUnitMatches.length === 1 && perUnitMatches[0]?.[1]) {
      const unit = perUnitMatches[0][1].toLowerCase() === "kg" ? "g" : "ml";
      return { quantity: 1_000, unit, packCount: 1, total: 1_000 };
    }
    return null;
  }
  if (matches.length !== 1) {
    return null;
  }

  const match = matches[0];
  if (match === undefined || hasUnsupportedPackContext(title, match)) {
    return null;
  }

  const rawQuantity = match[2];
  const rawUnit = match[3];
  if (rawQuantity === undefined || rawUnit === undefined) {
    return null;
  }

  const conversion = UNIT_CONVERSIONS[rawUnit.toLowerCase()];
  const parsedQuantity = parsePositiveNumber(rawQuantity);
  if (conversion === undefined || parsedQuantity === null) {
    return null;
  }

  const rawPackCount = match[1];
  const packCount = rawPackCount === undefined ? 1 : Number(rawPackCount);
  if (!Number.isSafeInteger(packCount) || packCount <= 0) {
    return null;
  }

  const quantity = parsedQuantity * conversion.multiplier;
  const total = quantity * packCount;
  if (
    !Number.isFinite(quantity) ||
    !Number.isFinite(total) ||
    quantity > Number.MAX_SAFE_INTEGER ||
    total > Number.MAX_SAFE_INTEGER
  ) {
    return null;
  }

  return { quantity, unit: conversion.unit, packCount, total };
}
