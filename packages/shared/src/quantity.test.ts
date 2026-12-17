import { describe, expect, it } from "vitest";
import { parseQuantity, quantityFromAmount } from "./quantity.js";

describe("parseQuantity", () => {
  it.each([
    ["Marca A 500 g", { quantity: 500, unit: "g", packCount: 1, total: 500 }],
    ["Marca A 1 kg", { quantity: 1_000, unit: "g", packCount: 1, total: 1_000 }],
    ["Marca A 1,5 kg", { quantity: 1_500, unit: "g", packCount: 1, total: 1_500 }],
    ["Marca A 0.75 KG", { quantity: 750, unit: "g", packCount: 1, total: 750 }],
    ["Marca A 250g", { quantity: 250, unit: "g", packCount: 1, total: 250 }],
    ["Marca A 250 ml", { quantity: 250, unit: "ml", packCount: 1, total: 250 }],
    ["Marca A 2 l", { quantity: 2_000, unit: "ml", packCount: 1, total: 2_000 }],
    ["Marca A 1,25 L", { quantity: 1_250, unit: "ml", packCount: 1, total: 1_250 }],
    ["Marca A 0.5l", { quantity: 500, unit: "ml", packCount: 1, total: 500 }],
    ["Marca A 6 pz", { quantity: 6, unit: "pz", packCount: 1, total: 6 }],
    ["Marca A 60 lavaggi", { quantity: 60, unit: "lavaggi", packCount: 1, total: 60 }],
    ["Marca A 1 lavaggio", { quantity: 1, unit: "lavaggi", packCount: 1, total: 1 }],
  ] as const)("parses %s", (title, expected) => {
    expect(parseQuantity(title)).toEqual(expected);
  });

  it.each([
    ["Marca A cassetta al kg", { quantity: 1_000, unit: "g", packCount: 1, total: 1_000 }],
    ["Marca A sfuso al l", { quantity: 1_000, unit: "ml", packCount: 1, total: 1_000 }],
  ] as const)("parses an explicit per-unit sale in %s", (title, expected) => {
    expect(parseQuantity(title)).toEqual(expected);
  });

  it.each([
    ["Marca A 3 x 500 g", { quantity: 500, unit: "g", packCount: 3, total: 1_500 }],
    ["Marca A 3×500 g", { quantity: 500, unit: "g", packCount: 3, total: 1_500 }],
    ["Marca A 3X500g", { quantity: 500, unit: "g", packCount: 3, total: 1_500 }],
    ["Marca A 2 × 0,75 l", { quantity: 750, unit: "ml", packCount: 2, total: 1_500 }],
    ["Marca A 4 x 1.5 kg", { quantity: 1_500, unit: "g", packCount: 4, total: 6_000 }],
    ["Marca A 2 x 30 lavaggi", { quantity: 30, unit: "lavaggi", packCount: 2, total: 60 }],
  ] as const)("parses multipack %s", (title, expected) => {
    expect(parseQuantity(title)).toEqual(expected);
  });

  it.each([
    "Marca A senza formato",
    "Marca A 500 grammi",
    "Marca A 1 litro",
    "Marca A 0 g",
    "Marca A 0,0 l",
    "Marca A 0 x 500 g",
    "Marca A -500 g",
    "Marca A - 500 g",
    "Marca A +500 g",
    "Marca A .5 l",
    "Marca A 1.2.3 kg",
    "Marca A X500G",
    "Marca A 500gg",
  ])("returns null for missing or invalid quantity in %s", (title) => {
    expect(parseQuantity(title)).toBeNull();
  });

  it.each([
    "Marca A 500 g oppure 750 g",
    "Marca A 3 x 500 g + 2 x 250 g",
    "Marca A 1 l / 6 pz",
    "Marca A 500 g x 3",
    "Marca A 3 * 500 g",
    "Marca A 2 confezioni da 500 g",
  ])("returns null for ambiguous or unsupported multipack syntax in %s", (title) => {
    expect(parseQuantity(title)).toBeNull();
  });

  it("handles non-breaking spaces around a multipack separator", () => {
    expect(parseQuantity("Marca A 3\u00a0×\u00a0500\u00a0g")).toEqual({
      quantity: 500,
      unit: "g",
      packCount: 3,
      total: 1_500,
    });
  });
});

describe("quantityFromAmount", () => {
  it.each([
    ["0.25", "kg", 250, "g"],
    ["1.5", "lt", 1_500, "ml"],
    ["6", "st", 6, "pz"],
    ["60", "wg", 60, "lavaggi"],
    ["0,5", "l", 500, "ml"],
  ] as const)("converts %s %s", (amount, unit, quantity, expectedUnit) => {
    expect(quantityFromAmount(amount, unit)).toEqual({
      quantity,
      unit: expectedUnit,
      packCount: 1,
      total: quantity,
    });
  });

  it("applies pack count and rejects invalid input", () => {
    expect(quantityFromAmount("0.3", "kg", 2)).toEqual({
      quantity: 300,
      unit: "g",
      packCount: 2,
      total: 600,
    });
    expect(quantityFromAmount("0", "kg")).toBeNull();
    expect(quantityFromAmount("-1", "kg")).toBeNull();
    expect(quantityFromAmount("abc", "kg")).toBeNull();
    expect(quantityFromAmount("1", "bundle")).toBeNull();
    expect(quantityFromAmount("1", "kg", 0)).toBeNull();
  });
});
