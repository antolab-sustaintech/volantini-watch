import { describe, expect, it } from "vitest";
import { canonicalProductIdentity, normalizeProductText } from "./product-identity.js";

const identity = {
  category: "Categoria Sintetica",
  brand: "Marca Sintetica",
  productLine: "Linea Sintetica",
  variant: "Variante Sintetica",
  facets: { organic: true, form: "liquid" },
  comparisonUnit: "eur_per_l" as const,
};

describe("canonical product identity", () => {
  it("normalizes structured fields without using fuzzy identity", () => {
    expect(normalizeProductText("  Càtegoria   Sintetica ")).toBe("categoria sintetica");
    expect(canonicalProductIdentity(identity)).toBe(canonicalProductIdentity({
      ...identity,
      category: "categoria sintetica",
      facets: { form: "liquid", organic: true },
    }));
  });

  it("keeps meaningful variants and comparison units distinct", () => {
    expect(canonicalProductIdentity(identity)).not.toBe(canonicalProductIdentity({
      ...identity,
      variant: "Another variant",
    }));
    expect(canonicalProductIdentity(identity)).not.toBe(canonicalProductIdentity({
      ...identity,
      comparisonUnit: "eur_per_kg",
    }));
  });

  it("rejects empty structured keys", () => {
    expect(() => normalizeProductText("---")).toThrow();
  });
});
