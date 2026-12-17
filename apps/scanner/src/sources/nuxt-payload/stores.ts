import type { SourceStore } from "../contract.js";
import { decodeNuxtData } from "./nuxt.js";
import { NuxtPayloadStoreSchema, NuxtPayloadStoresContainerSchema } from "./schemas.js";

function findRawStores(data: Record<string, unknown>): unknown[] {
  const direct = NuxtPayloadStoresContainerSchema.safeParse(data);
  if (direct.success) return direct.data.stores;
  for (const value of Object.values(data)) {
    const parsed = NuxtPayloadStoresContainerSchema.safeParse(value);
    if (parsed.success) return parsed.data.stores;
  }
  throw new Error("NuxtPayload stores payload is missing the stores array");
}

export function parseStoresPage(html: string): SourceStore[] {
  const rawStores = findRawStores(decodeNuxtData(html));
  return rawStores.map((raw, index) => {
    const parsed = NuxtPayloadStoreSchema.safeParse(raw);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const path = issue?.path.join(".") || "store";
      throw new Error(`Invalid nuxt-payload store at index ${index + 1}: ${path}: ${issue?.message ?? "validation failed"}`);
    }
    const store = parsed.data;
    const city = store.city.trim();
    const street = store.street.trim();
    const province = store.province.trim();
    const zip = store.zip.trim();
    return {
      externalId: store.storeId,
      name: [city, street].filter(Boolean).join(" - ") || store.storeId,
      description: null,
      city: city || null,
      province: province || null,
      cap: /^\d{5}$/.test(zip) ? zip : null,
      lat: store.position.lat,
      lon: store.position.lng,
      // The source `open` flag reflects whether the store is open right now
      // (at request time), not whether it is permanently closed. Only an
      // explicit renovation flag excludes a store from scans.
      isClosed: store.underRenovation === true,
    };
  });
}
