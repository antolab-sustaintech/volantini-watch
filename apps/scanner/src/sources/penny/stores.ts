import type { SourceStore } from "../contract.js";
import { decodeNuxtData } from "./nuxt.js";
import { PennyStoreSchema, PennyStoresContainerSchema } from "./schemas.js";

function findRawStores(data: Record<string, unknown>): unknown[] {
  const direct = PennyStoresContainerSchema.safeParse(data);
  if (direct.success) return direct.data.stores;
  for (const value of Object.values(data)) {
    const parsed = PennyStoresContainerSchema.safeParse(value);
    if (parsed.success) return parsed.data.stores;
  }
  throw new Error("Penny stores payload is missing the stores array");
}

export function parseStoresPage(html: string): SourceStore[] {
  const rawStores = findRawStores(decodeNuxtData(html));
  return rawStores.map((raw, index) => {
    const parsed = PennyStoreSchema.safeParse(raw);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const path = issue?.path.join(".") || "store";
      throw new Error(`Invalid penny store at index ${index + 1}: ${path}: ${issue?.message ?? "validation failed"}`);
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
      isClosed: store.open === false || store.underRenovation === true,
    };
  });
}
