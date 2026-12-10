import type { ParsedQuantity, QuantityUnit } from "./quantity.js";

export type UnitPriceUnit =
  | "eur_per_kg"
  | "eur_per_l"
  | "eur_per_wash"
  | "eur_per_unit";

export interface EffectiveUnitPrice {
  /** Price in euros per comparison unit, rounded to four decimal places. */
  value: number;
  unit: UnitPriceUnit;
}

const UNIT_PRICE_UNITS: Readonly<Record<QuantityUnit, UnitPriceUnit>> = {
  g: "eur_per_kg",
  ml: "eur_per_l",
  pz: "eur_per_unit",
  lavaggi: "eur_per_wash",
};

function roundToFourDecimals(value: number): number | null {
  const scaled = value * 10_000;
  if (!Number.isFinite(scaled)) {
    return null;
  }
  return Math.round(scaled) / 10_000;
}

/** Returns null unless both the amount and comparison quantity are safe to use. */
export function calculateEffectiveUnitPrice(
  totalCents: number | null,
  quantity: ParsedQuantity | null,
): EffectiveUnitPrice | null {
  if (
    totalCents === null ||
    quantity === null ||
    !Number.isSafeInteger(totalCents) ||
    totalCents < 0 ||
    !Number.isFinite(quantity.total) ||
    quantity.total <= 0
  ) {
    return null;
  }

  const euros = totalCents / 100;
  const comparisonQuantity =
    quantity.unit === "g" || quantity.unit === "ml"
      ? quantity.total / 1_000
      : quantity.total;
  const value = roundToFourDecimals(euros / comparisonQuantity);

  return value === null
    ? null
    : { value, unit: UNIT_PRICE_UNITS[quantity.unit] };
}
