import { z } from "zod";

export const StoreRecordSchema = z.looseObject({
  abbrev: z.string().min(1),
  name: z.string().min(1),
  description: z.string().nullable(),
  city: z.string().min(1),
  province: z.string().min(1),
  zipCode: z.string().min(1),
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  closed: z.boolean(),
});

export const AllStoresResponseSchema = z.looseObject({
  stores: z.array(StoreRecordSchema),
});

export const DigitalGridItemSchema = z.looseObject({
  id: z.string().min(1),
  code: z.string().min(1),
  title: z.string().min(1),
  prezzo: z.number().finite().nonnegative(),
  promozioni_prezzoPromo: z.array(z.number().finite().nonnegative()),
  promozioni_scontoPercentuale: z.array(z.string()),
  promozioni_codMeccanica: z.array(z.string()),
  promozioni_codMeccanicaComplessa: z.array(z.string()),
  promozioni_desMeccanica: z.array(z.string()),
  promozioni_dataInizioPromoArticolo: z.array(z.string().min(1)),
  promozioni_dataFinePromoArticolo: z.array(z.string().min(1)),
  promozioni_paghi: z.array(z.number().int().nonnegative()),
  promozioni_nonPaghi: z.array(z.number().int().nonnegative()),
  promozioni_portiVia: z.array(z.number().int().nonnegative()),
  flgIntegrale: z.boolean(),
  flgBiologico: z.boolean(),
});

/** Items stay unknown here so one malformed item cannot reject the whole page. */
export const DigitalGridResponseSchema = z.looseObject({
  status: z.string().min(1),
  error_code: z.number().int(),
  item_found: z.number().int().nonnegative(),
  items: z.array(z.unknown()),
});

export type StoreRecord = z.infer<typeof StoreRecordSchema>;
export type AllStoresResponse = z.infer<typeof AllStoresResponseSchema>;
export type DigitalGridItem = z.infer<typeof DigitalGridItemSchema>;
export type DigitalGridResponse = z.infer<typeof DigitalGridResponseSchema>;

export interface StructuredJsonStore {
  abbrev: string;
  name: string;
  description: string | null;
  city: string;
  province: string;
  zipCode: string;
  lat: number;
  lon: number;
  closed: boolean;
}

export interface OfferItemError {
  /** Zero-based index within the source page, including invalid items. */
  index: number;
  error: z.ZodError<DigitalGridItem>;
}

export interface ParsedOfferPage {
  status: string;
  errorCode: number;
  itemFound: number;
  rawItemCount: number;
  /** Non-offer parent/group records intentionally ignored by the adapter. */
  ignoredItemCount: number;
  items: DigitalGridItem[];
  invalidItems: OfferItemError[];
}

export function parseStoresResponse(input: unknown): StructuredJsonStore[] {
  return AllStoresResponseSchema.parse(input).stores.map((store) => ({
    abbrev: store.abbrev,
    name: store.name,
    description: store.description,
    city: store.city,
    province: store.province,
    zipCode: store.zipCode,
    lat: store.latitude,
    lon: store.longitude,
    closed: store.closed,
  }));
}

export function parseDigitalGridItem(input: unknown) {
  return DigitalGridItemSchema.safeParse(input);
}

export function parseDigitalGridResponse(input: unknown): ParsedOfferPage {
  const response = DigitalGridResponseSchema.parse(input);
  const items: DigitalGridItem[] = [];
  const invalidItems: OfferItemError[] = [];
  let ignoredItemCount = 0;

  response.items.forEach((item, index) => {
    if (typeof item === "object" && item !== null) {
      const candidate = item as Record<string, unknown>;
      if (
        typeof candidate.title === "string" &&
        candidate.title.startsWith("Parent_") &&
        Array.isArray(candidate.related_items)
      ) {
        ignoredItemCount += 1;
        return;
      }
    }
    const result = parseDigitalGridItem(item);
    if (result.success) {
      items.push(result.data);
    } else {
      invalidItems.push({ index, error: result.error });
    }
  });

  return {
    status: response.status,
    errorCode: response.error_code,
    itemFound: response.item_found,
    rawItemCount: response.items.length,
    ignoredItemCount,
    items,
    invalidItems,
  };
}
