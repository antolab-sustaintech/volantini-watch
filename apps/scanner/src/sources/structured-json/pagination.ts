import type {
  DigitalGridItem,
  OfferItemError,
  ParsedOfferPage,
} from "./schemas.js";

export interface PaginatedOfferItemError extends OfferItemError {
  /** Zero-based source page containing the invalid item. */
  page: number;
}

export interface PaginatedOffers {
  itemFound: number;
  pageCount: number;
  ignoredItemCount: number;
  items: DigitalGridItem[];
  invalidItems: PaginatedOfferItemError[];
}

export async function paginateOfferPages(
  fetchPage: (page: number) => Promise<ParsedOfferPage>,
  maxPages: number,
): Promise<PaginatedOffers> {
  if (!Number.isInteger(maxPages) || maxPages < 1) {
    throw new RangeError("maxPages must be a positive integer");
  }

  const items: DigitalGridItem[] = [];
  const invalidItems: PaginatedOfferItemError[] = [];
  let ignoredItemCount = 0;
  let itemFound: number | null = null;
  let receivedItems = 0;
  let page = 0;

  while (itemFound === null || receivedItems < itemFound) {
    if (page >= maxPages) {
      throw new Error(
        `structured-json pagination needs more than the configured ${maxPages} pages`,
      );
    }

    const current = await fetchPage(page);
    if (itemFound === null) {
      itemFound = current.itemFound;
    } else if (current.itemFound !== itemFound) {
      throw new Error("structured-json item_found changed during pagination");
    }

    receivedItems += current.rawItemCount;
    ignoredItemCount += current.ignoredItemCount;
    items.push(...current.items);
    invalidItems.push(
      ...current.invalidItems.map((invalid) => ({ ...invalid, page })),
    );
    page += 1;

    if (receivedItems < itemFound && current.rawItemCount === 0) {
      throw new Error(
        `structured-json returned an empty page after ${receivedItems}/${itemFound} items`,
      );
    }
  }

  return {
    itemFound: itemFound ?? 0,
    pageCount: page,
    ignoredItemCount,
    items,
    invalidItems,
  };
}
