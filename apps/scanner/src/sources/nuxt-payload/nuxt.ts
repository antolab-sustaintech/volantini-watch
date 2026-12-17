import { createHash } from "node:crypto";

const NUXT_SCRIPT_PATTERN =
  /<script[^>]*type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/i;

function specialNumber(value: number): unknown {
  if (value === -1) return undefined;
  if (value === -2) return Number.NaN;
  if (value === -3) return Number.POSITIVE_INFINITY;
  if (value === -4) return Number.NEGATIVE_INFINITY;
  if (value === -5) return -0;
  return undefined;
}

function createDevalueDecoder(values: readonly unknown[]): (index: number) => unknown {
  const cache = new Map<number, unknown>();
  const active = new Set<number>();

  function resolveEntry(value: unknown): unknown {
    if (typeof value === "number") {
      if (Number.isInteger(value) && value >= 0) return resolveIndex(value);
      if (value < 0) return specialNumber(value);
    }
    return value;
  }

  function resolveIndex(index: number): unknown {
    if (index < 0) return specialNumber(index);
    if (cache.has(index)) return cache.get(index);
    if (active.has(index)) return undefined;
    const raw = values[index];
    if (raw === null || typeof raw !== "object") {
      cache.set(index, raw);
      return raw;
    }
    if (Array.isArray(raw)) {
      if (typeof raw[0] === "string") {
        const label = raw[0];
        const target = raw[1];
        if (
          typeof target === "number"
          && ["ShallowReactive", "Reactive", "Ref", "EmptyRef"].includes(label)
        ) {
          const resolved = resolveIndex(target);
          cache.set(index, resolved);
          return resolved;
        }
        return raw;
      }
      const result: unknown[] = [];
      cache.set(index, result);
      active.add(index);
      for (const entry of raw) result.push(resolveEntry(entry));
      active.delete(index);
      return result;
    }
    const result: Record<string, unknown> = {};
    cache.set(index, result);
    active.add(index);
    for (const [key, entry] of Object.entries(raw)) {
      result[key] = resolveEntry(entry);
    }
    active.delete(index);
    return result;
  }

  return resolveIndex;
}

/**
 * Extracts and decodes the public Nuxt server payload from a page response.
 * It only returns in-memory data; callers never persist the raw response.
 */
export function decodeNuxtPayload(html: string): unknown {
  const match = NUXT_SCRIPT_PATTERN.exec(html);
  if (!match?.[1]) throw new Error("Nuxt payload script not found");
  const parsed = JSON.parse(match[1]) as unknown;
  if (!Array.isArray(parsed)) throw new Error("Nuxt payload must be an array");
  return createDevalueDecoder(parsed)(1);
}

export function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
  return value as Record<string, unknown>;
}

export function decodeNuxtData(html: string): Record<string, unknown> {
  const root = asRecord(decodeNuxtPayload(html), "Nuxt root");
  return asRecord(root.data, "Nuxt data");
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value !== null && typeof value === "object") {
    const source = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) {
      sorted[key] = canonicalize(source[key]);
    }
    return sorted;
  }
  return value;
}

/** Deterministic JSON serialization for content-identity hashing. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

export function sha256Canonical(value: unknown): string {
  return createHash("sha256").update(canonicalJson(value)).digest("hex");
}
