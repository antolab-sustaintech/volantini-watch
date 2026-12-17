import { z } from "zod";

export const EmbeddedJsonStoreSchema = z.looseObject({
  objectNumber: z.string().min(1),
  objectType: z.string().min(1),
  storeName: z.string().nullable().optional(),
  address: z.looseObject({
    streetName: z.string().nullable().optional(),
    streetNumber: z.string().nullable().optional(),
    city: z.string().nullable(),
    zip: z.string().nullable(),
    state: z.string().nullable(),
    longitude: z.number().finite().min(-180).max(180),
    latitude: z.number().finite().min(-90).max(90),
  }),
  status: z.looseObject({
    name: z.string().min(1),
  }),
  marketingData: z.looseObject({
    offerRegion: z.number().int().optional(),
    offerRegionName: z.string().optional(),
  }).optional(),
});

export const EmbeddedJsonDiscountSchema = z.looseObject({
  discountText: z.string().optional(),
  deletedPrice: z.number().finite().nonnegative().optional(),
});

export const EmbeddedJsonPackagingSchema = z.looseObject({
  text: z.string().optional(),
});

export const EmbeddedJsonBasePriceSchema = z.looseObject({
  text: z.string().optional(),
});

export const EmbeddedJsonPriceCoreSchema = z.looseObject({
  price: z.number().finite().nonnegative(),
  oldPrice: z.number().finite().nonnegative().optional(),
  discount: EmbeddedJsonDiscountSchema.optional(),
  packaging: EmbeddedJsonPackagingSchema.optional(),
  basePrice: EmbeddedJsonBasePriceSchema.optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  endDateExclusive: z.string().optional(),
  currencyCode: z.string().optional(),
});

export const EmbeddedJsonLoyaltyPriceSchema = z.looseObject({
  price: EmbeddedJsonPriceCoreSchema,
  loyaltyText: z.string().optional(),
  highlightText: z.string().optional(),
});

const NormalizedPriceGroupSchema = z.looseObject({
  currentPrice: EmbeddedJsonPriceCoreSchema.optional(),
  loyaltyPrice: EmbeddedJsonLoyaltyPriceSchema.optional(),
});

export const EmbeddedJsonPriceGroupSchema = z.preprocess(
  (raw) => {
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return raw;
    const record = raw as Record<string, unknown>;
    const normalized: Record<string, unknown> = {};
    if ("currentPrice" in record) normalized.currentPrice = record.currentPrice;
    if ("loyaltyPrice" in record) normalized.loyaltyPrice = record.loyaltyPrice;
    for (const [key, value] of Object.entries(record)) {
      if (
        key === "currentPrice"
        || key === "loyaltyPrice"
        || !key.startsWith("current")
        || !key.endsWith("Price")
      ) {
        continue;
      }
      if (value === null || typeof value !== "object" || Array.isArray(value)) continue;
      const source = value as Record<string, unknown>;
      const normalizedLoyalty: Record<string, unknown> = { price: source.price };
      for (const [innerKey, innerValue] of Object.entries(source)) {
        if (
          innerKey !== "highlightText"
          && innerKey.endsWith("Text")
          && typeof innerValue === "string"
        ) {
          normalizedLoyalty.loyaltyText = innerValue;
          break;
        }
      }
      normalized.loyaltyPrice = normalizedLoyalty;
      break;
    }
    return normalized;
  },
  NormalizedPriceGroupSchema,
);

export const EmbeddedJsonProductSchema = z.looseObject({
  productId: z.union([z.string().min(1), z.number().int()]).transform(String),
  erpNumber: z.union([z.string(), z.number()]).optional(),
  title: z.string().min(1),
  fullTitle: z.string().optional(),
  brand: z.looseObject({
    name: z.string().min(1),
  }).nullable().optional(),
  productType: z.string().optional(),
  store: z.boolean().optional(),
  online: z.boolean().optional(),
  storeStartDate: z.number().int().nonnegative().nullable().optional(),
  storeEndDate: z.number().int().nonnegative().nullable().optional(),
  regions: z.array(z.number()).optional(),
  regionsPrices: z.record(z.string(), EmbeddedJsonPriceGroupSchema),
  preventSelling: z.boolean().optional(),
});

export type EmbeddedJsonStore = z.infer<typeof EmbeddedJsonStoreSchema>;
export type EmbeddedJsonPriceCore = z.infer<typeof EmbeddedJsonPriceCoreSchema>;
export type EmbeddedJsonLoyaltyPrice = z.infer<typeof EmbeddedJsonLoyaltyPriceSchema>;
export type EmbeddedJsonPriceGroup = z.infer<typeof EmbeddedJsonPriceGroupSchema>;
export type EmbeddedJsonProduct = z.infer<typeof EmbeddedJsonProductSchema>;
