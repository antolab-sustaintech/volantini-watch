function specialNumber(value: number): unknown {
  if (value === -1) return undefined;
  if (value === -2) return Number.NaN;
  if (value === -3) return Number.POSITIVE_INFINITY;
  if (value === -4) return Number.NEGATIVE_INFINITY;
  if (value === -5) return -0;
  return undefined;
}

/** Decode the public Nuxt-style devalue array used by static payload files. */
export function decodeDevalueArray(input: unknown): unknown {
  if (!Array.isArray(input)) throw new Error("Embedded payload must be an array");
  const values = input as readonly unknown[];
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

  return resolveIndex(1);
}
