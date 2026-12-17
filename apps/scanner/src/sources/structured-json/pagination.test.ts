import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { paginateOfferPages } from "./pagination.js";
import {
  parseDigitalGridResponse,
  type ParsedOfferPage,
} from "./schemas.js";

async function fixtureItems() {
  const contents = await readFile(
    new URL(
      "../../../../../fixtures/structured-json/offer-page.json",
      import.meta.url,
    ),
    "utf8",
  );
  return parseDigitalGridResponse(JSON.parse(contents) as unknown).items;
}

function page(
  itemFound: number,
  items: Awaited<ReturnType<typeof fixtureItems>>,
): ParsedOfferPage {
  return {
    status: "OK",
    errorCode: 200,
    itemFound,
    rawItemCount: items.length,
    ignoredItemCount: 0,
    items,
    invalidItems: [],
  };
}

describe("paginateOfferPages", () => {
  it("fetches sequential zero-based pages until item_found is covered", async () => {
    const items = await fixtureItems();
    const requestedPages: number[] = [];

    const result = await paginateOfferPages(async (pageNumber) => {
      requestedPages.push(pageNumber);
      return page(
        3,
        pageNumber === 0 ? items.slice(0, 2) : items.slice(2, 3),
      );
    }, 2);

    expect(requestedPages).toEqual([0, 1]);
    expect(result.itemFound).toBe(3);
    expect(result.pageCount).toBe(2);
    expect(result.items.map((item) => item.code)).toEqual([
      "SYN0001",
      "SYN0002",
      "SYN0003",
    ]);
  });

  it("enforces maxPages rather than returning silently partial coverage", async () => {
    const items = await fixtureItems();
    let calls = 0;

    await expect(
      paginateOfferPages(async () => {
        calls += 1;
        return page(3, items.slice(0, 2));
      }, 1),
    ).rejects.toThrow("more than the configured 1 pages");
    expect(calls).toBe(1);
  });

  it("stops with an error if the source ends before item_found", async () => {
    await expect(
      paginateOfferPages(async () => page(2, []), 3),
    ).rejects.toThrow("empty page after 0/2 items");
  });
});
