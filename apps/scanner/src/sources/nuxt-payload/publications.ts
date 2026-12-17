import type { SourcePublication } from "../contract.js";
import { decodeNuxtData } from "./nuxt.js";
import {
  NuxtPayloadCategoryPageSchema,
  NuxtPayloadOfferteGroupSchema,
  NuxtPayloadProductSchema,
  type NuxtPayloadCategory,
  type NuxtPayloadCategoryPage,
} from "./schemas.js";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isoDateOrNull(value: string | undefined): string | null {
  if (!value || !ISO_DATE.test(value)) return null;
  return Number.isFinite(Date.parse(`${value}T00:00:00Z`)) ? value : null;
}

function minDate(current: string | null, next: string | null): string | null {
  if (!next) return current;
  if (!current || next < current) return next;
  return current;
}

function maxDate(current: string | null, next: string | null): string | null {
  if (!next) return current;
  if (!current || next > current) return next;
  return current;
}

function flyerRootCategory(path: readonly NuxtPayloadCategory[]): NuxtPayloadCategory | null {
  if (path.length < 2) return null;
  const first = path[0];
  if (!first || !first.slug.startsWith("tutte-le-offerte")) return null;
  return path[1] ?? null;
}

function findGroupData(data: Record<string, unknown>): {
  key: string;
  raw: unknown;
} {
  for (const [key, value] of Object.entries(data)) {
    if (key.startsWith("product-group-")) return { key, raw: value };
  }
  throw new Error("NuxtPayload offerte payload is missing the product group");
}

function findCategoryPageData(data: Record<string, unknown>): {
  key: string;
  raw: unknown;
} {
  for (const [key, value] of Object.entries(data)) {
    if (key.startsWith("page-with-products-") || key.startsWith("product-group-")) {
      return { key, raw: value };
    }
  }
  throw new Error("NuxtPayload category payload is missing the product group");
}

/**
 * Reads the active flyer publication(s) exposed by the public offers page.
 * The flyer root category gives a stable category key plus its descriptive slug.
 */
export function parseOffertePage(
  html: string,
  baseUrl: string | URL,
): SourcePublication[] {
  const data = decodeNuxtData(html);
  const groupEntry = findGroupData(data);
  const groupParsed = NuxtPayloadOfferteGroupSchema.safeParse(groupEntry.raw);
  if (!groupParsed.success) throw new Error("NuxtPayload offerte product group is malformed");
  const group = groupParsed.data;
  if (group.products.length === 0 && group.total === 0) return [];

  const roots = new Map<string, {
    category: NuxtPayloadCategory;
    validFrom: string | null;
    validTo: string | null;
  }>();
  for (const rawProduct of group.products) {
    const parsed = NuxtPayloadProductSchema.safeParse(rawProduct);
    if (!parsed.success) continue;
    const product = parsed.data;
    let root: NuxtPayloadCategory | null = null;
    for (const path of product.parentCategories ?? []) {
      const candidate = flyerRootCategory(path);
      if (candidate) {
        root = candidate;
        break;
      }
    }
    if (!root) continue;
    const existing = roots.get(root.key) ?? {
      category: root,
      validFrom: null,
      validTo: null,
    };
    const start = isoDateOrNull(product.price.validityStart);
    const end = isoDateOrNull(product.price.validityEnd);
    existing.validFrom = minDate(existing.validFrom, start);
    existing.validTo = maxDate(existing.validTo, end);
    roots.set(root.key, existing);
  }
  if (roots.size === 0) {
    throw new Error("NuxtPayload offerte payload has no active flyer publication");
  }
  const base = new URL(baseUrl);
  return [...roots.values()]
    .map(({ category, validFrom, validTo }) => ({
      externalId: category.key,
      slug: category.slug,
      title: category.name,
      sourceUrl: new URL(`/categorie/${category.slug}`, base).toString(),
      validFrom,
      validTo,
    }))
    .sort((left, right) => left.externalId.localeCompare(right.externalId));
}

export interface ParsedNuxtPayloadCategoryPage {
  products: unknown[];
  total: number;
  pages: number;
  dataKey: string;
}

export function parseCategoryPage(
  html: string,
  slug?: string,
): ParsedNuxtPayloadCategoryPage {
  const data = decodeNuxtData(html);
  const pageEntry = findCategoryPageData(data);
  if (slug && !pageEntry.key.includes(`/categories/${slug}/`)) {
    throw new Error("NuxtPayload category payload does not match the requested publication");
  }
  const parsed = NuxtPayloadCategoryPageSchema.safeParse(pageEntry.raw);
  if (!parsed.success) throw new Error("NuxtPayload category product page is malformed");
  const page: NuxtPayloadCategoryPage = parsed.data;
  return {
    products: page.products,
    total: page.total,
    pages: page.pages,
    dataKey: pageEntry.key,
  };
}
