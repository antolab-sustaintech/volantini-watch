import { parse } from "node-html-parser";
import type { SourceStore } from "../contract.js";
import { decodeDevalueArray } from "./devalue.js";
import { EmbeddedJsonStoreSchema } from "./schemas.js";

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  quot: '"',
  amp: "&",
  apos: "'",
  lt: "<",
  gt: ">",
  nbsp: " ",
};

export function decodeHtmlEntities(value: string): string {
  return value.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (match, decimal, hex, name) => {
    if (typeof decimal === "string") {
      const code = Number(decimal);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    if (typeof hex === "string") {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    if (typeof name === "string") {
      return NAMED_ENTITIES[name.toLowerCase()] ?? match;
    }
    return match;
  });
}

export interface StoreSitemapPage {
  slug: string;
  payloadPath: string;
}

export function parseStoreSitemap(
  xml: string,
  baseUrl: string | URL,
): StoreSitemapPage[] {
  const base = new URL(baseUrl);
  const pages = new Map<string, StoreSitemapPage>();
  for (const match of xml.matchAll(/<loc>([^<]+)<\/loc>/gi)) {
    const raw = decodeHtmlEntities(match[1]?.trim() ?? "");
    if (!raw) continue;
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      continue;
    }
    if (url.origin !== base.origin) continue;
    const pathMatch = /^\/s\/it-IT\/ricerca-negozio\/([^/]+)\/?$/.exec(url.pathname);
    const slug = pathMatch?.[1];
    if (!slug) continue;
    if (pages.has(slug)) continue;
    pages.set(slug, {
      slug,
      payloadPath: `/s/it-IT/ricerca-negozio/${slug}/_payload.json`,
    });
  }
  return [...pages.values()].sort((left, right) => left.slug.localeCompare(right.slug));
}

function findStoreArray(value: unknown, seen: Set<object>): unknown[] | null {
  if (value === null || typeof value !== "object") return null;
  if (seen.has(value)) return null;
  seen.add(value);
  if (Array.isArray(value)) {
    if (value.length > 0) {
      const first = value[0];
      if (
        first !== null
        && typeof first === "object"
        && !Array.isArray(first)
        && "objectNumber" in first
        && "objectType" in first
      ) {
        return value;
      }
    }
    for (const item of value) {
      const found = findStoreArray(item, seen);
      if (found) return found;
    }
    return null;
  }
  for (const inner of Object.values(value as Record<string, unknown>)) {
    const found = findStoreArray(inner, seen);
    if (found) return found;
  }
  return null;
}

export function parseCityStores(payload: unknown): SourceStore[] {
  const decoded = decodeDevalueArray(payload);
  const rawStores = findStoreArray(decoded, new Set<object>());
  if (!rawStores) return [];
  return rawStores.map((raw, index) => {
    const parsed = EmbeddedJsonStoreSchema.safeParse(raw);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const path = issue?.path.join(".") || "store";
      throw new Error(`Invalid embedded-json store at index ${index + 1}: ${path}: ${issue?.message ?? "validation failed"}`);
    }
    const store = parsed.data;
    const city = store.address.city?.trim() ?? "";
    const street = [store.address.streetName?.trim(), store.address.streetNumber?.trim()]
      .filter(Boolean)
      .join(" ");
    const storeName = store.storeName?.trim() || city || store.objectNumber;
    const zip = store.address.zip?.trim() ?? "";
    return {
      externalId: store.objectNumber,
      name: street ? `${storeName} - ${street}` : storeName,
      description: null,
      city: city || null,
      province: store.address.state?.trim() || null,
      cap: /^\d{5}$/.test(zip) ? zip : null,
      lat: store.address.latitude,
      lon: store.address.longitude,
      isClosed: store.status.name.toLowerCase() !== "open",
    };
  });
}

export interface EmbeddedPublicationLink {
  externalId: string;
  slug: string;
  sourceUrl: string;
  title: string;
}

export function parseHomePublicationLinks(
  html: string,
  baseUrl: string | URL,
): EmbeddedPublicationLink[] {
  const base = new URL(baseUrl);
  const document = parse(html);
  const links = new Map<string, EmbeddedPublicationLink>();
  for (const anchor of document.querySelectorAll("a[href]")) {
    const href = anchor.getAttribute("href");
    if (!href) continue;
    let url: URL;
    try {
      url = new URL(href, base);
    } catch {
      continue;
    }
    const match = /^\/c\/store\/([^/]+)\/a(\d+)\/?$/.exec(url.pathname);
    const slug = match?.[1];
    const externalId = match?.[2];
    if (!slug || !externalId || links.has(externalId)) continue;
    const rawText = decodeHtmlEntities(anchor.textContent ?? "")
      .replace(/\s+/g, " ")
      .trim();
    const title = rawText
      .replace(/^da\s+\S+\s+\d{1,2}\/\d{1,2}\s+/i, "")
      .trim();
    links.set(externalId, {
      externalId,
      slug,
      sourceUrl: url.toString(),
      title: title || slug.replace(/-/g, " "),
    });
  }
  return [...links.values()];
}

export interface ParsedOfferPage {
  title: string | null;
  products: unknown[];
}

export function parseOfferPage(html: string): ParsedOfferPage {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const rawTitle = titleMatch?.[1]
    ? decodeHtmlEntities(titleMatch[1]).replace(/\s+/g, " ").trim()
    : null;
  const title = rawTitle ? rawTitle.split(" | ")[0]?.trim() || null : null;
  const products: unknown[] = [];
  for (const match of html.matchAll(/data-grid-data="([^"]*)"/gi)) {
    const encoded = match[1] ?? "";
    const decoded = decodeHtmlEntities(encoded);
    let parsed: unknown;
    try {
      parsed = JSON.parse(decoded) as unknown;
    } catch (error) {
      throw new Error("Embedded product data is not valid JSON", { cause: error });
    }
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Embedded product data must be a JSON object");
    }
    products.push(parsed);
  }
  if (products.length === 0) {
    throw new Error("Page has no embedded product data");
  }
  return { title, products };
}
