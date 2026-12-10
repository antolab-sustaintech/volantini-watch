import type { UnitPriceUnit } from "./unit-price.js";

export type ProductFacets = Record<string, string | boolean>;

export interface ProductIdentityInput {
  category: string;
  brand: string | null;
  productLine: string | null;
  variant: string | null;
  facets: ProductFacets;
  comparisonUnit: UnitPriceUnit | null;
}

export function normalizeProductText(value: string): string {
  const normalized = value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("it")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
  if (!normalized) throw new Error("Product identity fields must contain letters or numbers");
  return normalized;
}

export function canonicalProductIdentity(input: ProductIdentityInput): string {
  const facets = Object.entries(input.facets)
    .map(([key, value]) => [normalizeProductText(key), value] as const)
    .sort(([left], [right]) => left.localeCompare(right));
  return `volantini-watch:product:v1:${JSON.stringify([
    normalizeProductText(input.category),
    input.brand === null ? null : normalizeProductText(input.brand),
    input.productLine === null ? null : normalizeProductText(input.productLine),
    input.variant === null ? null : normalizeProductText(input.variant),
    facets,
    input.comparisonUnit,
  ])}`;
}
