import { z } from "zod";

export const NuxtPayloadPositionSchema = z.looseObject({
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
});

export const NuxtPayloadStoreSchema = z.looseObject({
  storeId: z.string().min(1),
  city: z.string(),
  position: NuxtPayloadPositionSchema,
  province: z.string(),
  street: z.string(),
  zip: z.string(),
  open: z.boolean(),
  underRenovation: z.boolean().optional(),
});

export const NuxtPayloadStoresContainerSchema = z.looseObject({
  stores: z.array(z.unknown()),
});

export const NuxtPayloadCategorySchema = z.looseObject({
  key: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
  orderHint: z.string().optional(),
});

export const NuxtPayloadPriceValueSchema = z.looseObject({
  value: z.number().int().nonnegative(),
  perStandardizedQuantity: z.number().finite().nonnegative().optional(),
  tags: z.array(z.string()).optional(),
  promotionType: z.string().optional(),
  promotionQuantity: z.number().finite().nonnegative().optional(),
  standardizedPromotionQuantity: z.number().finite().nonnegative().optional(),
});

export const NuxtPayloadPriceSchema = z.looseObject({
  regular: NuxtPayloadPriceValueSchema,
  crossed: z.number().int().nonnegative().optional(),
  loyalty: NuxtPayloadPriceValueSchema.optional(),
  discountPercentage: z.number().finite().optional(),
  validityStart: z.string().optional(),
  validityEnd: z.string().optional(),
  baseUnitLong: z.string().optional(),
  baseUnitShort: z.string().optional(),
  basePriceFactor: z.string().optional(),
});

export const NuxtPayloadBrandSchema = z.looseObject({
  name: z.string().min(1),
  slug: z.string().optional(),
});

export const NuxtPayloadProductSchema = z.looseObject({
  productId: z.string().min(1),
  sku: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().optional(),
  brand: NuxtPayloadBrandSchema.nullable().optional(),
  amount: z.union([z.string(), z.number()]).optional(),
  volumeLabelKey: z.string().optional(),
  volumeLabelLong: z.string().optional(),
  volumeLabelShort: z.string().optional(),
  packageLabel: z.string().optional(),
  packageLabelKey: z.string().optional(),
  descriptionLong: z.string().optional(),
  descriptionShort: z.string().optional(),
  bundleInfo: z.string().optional(),
  upsellSku: z.string().optional(),
  inPromotion: z.boolean().optional(),
  published: z.boolean().optional(),
  isOrganic: z.boolean().optional(),
  isWholemeal: z.boolean().optional(),
  price: NuxtPayloadPriceSchema,
  parentCategories: z.array(z.array(NuxtPayloadCategorySchema)).optional(),
});

export const NuxtPayloadOfferteGroupSchema = z.looseObject({
  products: z.array(z.unknown()),
  total: z.number().int().nonnegative(),
});

export const NuxtPayloadCategoryPageSchema = z.looseObject({
  products: z.array(z.unknown()),
  total: z.number().int().nonnegative(),
  pages: z.number().int().min(1),
});

export type NuxtPayloadStore = z.infer<typeof NuxtPayloadStoreSchema>;
export type NuxtPayloadProduct = z.infer<typeof NuxtPayloadProductSchema>;
export type NuxtPayloadCategory = z.infer<typeof NuxtPayloadCategorySchema>;
export type NuxtPayloadCategoryPage = z.infer<typeof NuxtPayloadCategoryPageSchema>;
