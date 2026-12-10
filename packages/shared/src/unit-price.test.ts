import { describe, expect, it } from "vitest";
import { parseQuantity } from "./quantity.js";
import { calculateEffectiveUnitPrice } from "./unit-price.js";
import type { ParsedQuantity } from "./quantity.js";

function quantity(total: number, unit: ParsedQuantity["unit"]): ParsedQuantity {
  return { quantity: total, unit, packCount: 1, total };
}

describe("calculateEffectiveUnitPrice", () => {
  it("computes EUR/kg from grams", () => {
    expect(
      calculateEffectiveUnitPrice(100, parseQuantity("Marca A 250 g")),
    ).toEqual({ value: 4, unit: "eur_per_kg" });
  });

  it("computes EUR/kg from kilograms", () => {
    expect(
      calculateEffectiveUnitPrice(300, parseQuantity("Marca A 1,5 kg")),
    ).toEqual({ value: 2, unit: "eur_per_kg" });
  });

  it("uses the total multipack weight", () => {
    expect(
      calculateEffectiveUnitPrice(300, parseQuantity("Marca A 3 x 500 g")),
    ).toEqual({ value: 2, unit: "eur_per_kg" });
  });

  it("computes EUR/l from millilitres and litres", () => {
    expect(
      calculateEffectiveUnitPrice(100, parseQuantity("Marca A 500 ml")),
    ).toEqual({ value: 2, unit: "eur_per_l" });
    expect(
      calculateEffectiveUnitPrice(250, parseQuantity("Marca A 2 l")),
    ).toEqual({ value: 1.25, unit: "eur_per_l" });
  });

  it("computes EUR/unit from pieces", () => {
    expect(
      calculateEffectiveUnitPrice(199, parseQuantity("Marca A 4 pz")),
    ).toEqual({ value: 0.4975, unit: "eur_per_unit" });
  });

  it("computes EUR/wash from washes", () => {
    expect(
      calculateEffectiveUnitPrice(999, parseQuantity("Marca A 60 lavaggi")),
    ).toEqual({ value: 0.1665, unit: "eur_per_wash" });
  });

  it("rounds to four decimal places", () => {
    expect(calculateEffectiveUnitPrice(100, quantity(3, "pz"))).toEqual({
      value: 0.3333,
      unit: "eur_per_unit",
    });
    expect(
      calculateEffectiveUnitPrice(199, parseQuantity("Marca A 1,5 l")),
    ).toEqual({ value: 1.3267, unit: "eur_per_l" });
  });

  it("allows a computable zero total", () => {
    expect(calculateEffectiveUnitPrice(0, quantity(1_000, "g"))).toEqual({
      value: 0,
      unit: "eur_per_kg",
    });
  });

  it.each([
    [null, quantity(500, "g")],
    [100, null],
    [-1, quantity(500, "g")],
    [10.5, quantity(500, "g")],
    [Number.NaN, quantity(500, "g")],
    [100, quantity(0, "g")],
    [100, quantity(-500, "g")],
    [100, quantity(Number.POSITIVE_INFINITY, "ml")],
  ] as const)("returns null for unsafe total cents or quantity", (cents, parsed) => {
    expect(calculateEffectiveUnitPrice(cents, parsed)).toBeNull();
  });

  it("returns null when title quantity is unknown or incompatible", () => {
    expect(
      calculateEffectiveUnitPrice(100, parseQuantity("Marca A formato unico")),
    ).toBeNull();
    expect(
      calculateEffectiveUnitPrice(100, parseQuantity("Marca A 500 grammi")),
    ).toBeNull();
  });
});
