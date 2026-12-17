import { z } from "zod";

export const PennyPositionSchema = z.looseObject({
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
});

export const PennyStoreSchema = z.looseObject({
  storeId: z.string().min(1),
  city: z.string(),
  position: PennyPositionSchema,
  province: z.string(),
  street: z.string(),
  zip: z.string(),
  open: z.boolean(),
  underRenovation: z.boolean().optional(),
});

export const PennyStoresContainerSchema = z.looseObject({
  stores: z.array(z.unknown()),
});

export const PennyCategorySchema = z.looseObject({
  key: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
  orderHint: z.string().optional(),
});

export const PennyPriceValueSchema = z.looseObject({
  value: z.number().int().nonnegative(),
  perStandardizedQuantity: z.number().finite().nonnegative().optional(),
  tags: z.array(z.string()).optional(),
  promotionType: z.string().optional(),
  promotionQuantity: z.number().finite().nonnegative().optional(),
  standardizedPromotionQuantity: z.number().finite().nonnegative().optional(),
});

export const PennyPriceSchema = z.looseObject({
  regular: PennyPriceValueSchema,
  crossed: z.number().int().nonnegative().optional(),
  loyalty: PennyPriceValueSchema.optional(),
  discountPercentage: z.number().finite().optional(),
  validityStart: z.string().optional(),
  validityEnd: z.string().optional(),
  baseUnitLong: z.string().optional(),
  baseUnitShort: z.string().optional(),
  basePriceFactor: z.string().optional(),
});

export const PennyBrandSchema = z.looseObject({
  name: z.string().min(1),
  slug: z.string().optional(),
});

export const PennyProductSchema = z.looseObject({
  productId: z.string().min(1),
  sku: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().optional(),
  brand: PennyBrandSchema.nullable().optional(),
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
  price: PennyPriceSchema,
  parentCategories: z.array(z.array(PennyCategorySchema)).optional(),
});

export const PennyOfferteGroupSchema = z.looseObject({
  products: z.array(z.unknown()),
  total: z.number().int().nonnegative(),
});

export const PennyCategoryPageSchema = z.looseObject({
  products: z.array(z.unknown()),
  total: z.number().int().nonnegative(),
  pages: z.number().int().min(1),
});

export type PennyStore = z.infer<typeof PennyStoreSchema>;
export type PennyProduct = z.infer<typeof PennyProductSchema>;
export type PennyCategory = z.infer<typeof PennyCategorySchema>;
export type PennyCategoryPage = z.infer<typeof PennyCategoryPageSchema>;
