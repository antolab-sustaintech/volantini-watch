import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { fixturesDirectory } from "./repo-root.js";
import {
  combinedContentHash,
  type StoredPublicationContent,
} from "./publication-content.js";
import {
  fetchPublicationContent,
  WHOLE_PUBLICATION_ROWS,
  type PageFetchRequest,
} from "./sources/structured-json/content.js";
import {
  parseDigitalGridResponse,
  type DigitalGridItem,
  type ParsedOfferPage,
} from "./sources/structured-json/index.js";

let items: DigitalGridItem[];

beforeAll(async () => {
  const json = JSON.parse(await readFile(resolve(fixturesDirectory, "structured-json/offer-page.json"), "utf8")) as unknown;
  items = parseDigitalGridResponse(json).items;
});

function page(itemFound: number, pageItems: DigitalGridItem[]): ParsedOfferPage {
  return {
    status: "OK",
    errorCode: 200,
    itemFound,
    rawItemCount: pageItems.length,
    ignoredItemCount: 0,
    items: pageItems,
    invalidItems: [],
  };
}

function stored(pageCount: number, hashes: string[]): StoredPublicationContent {
  return {
    publicationId: "publication",
    parserVersion: "parser-v1",
    contentHash: combinedContentHash("parser-v1", hashes),
    sourceItemCount: items.length,
    acceptedCount: items.length,
    rejectedCount: 0,
    ignoredCount: 0,
    pageCount,
    pages: hashes.map((contentHash, index) => ({
      contentHash,
      etag: `etag-${index}`,
      lastModified: null,
    })),
    verifiedAt: new Date(0),
  };
}

describe("publication content cache", () => {
  it("treats an all-304 response as unchanged without re-parsing offers", async () => {
    const requests: PageFetchRequest[] = [];
    const result = await fetchPublicationContent(async (request) => {
      requests.push(request);
      return { notModified: true, etag: request.etag, lastModified: null };
    }, stored(1, ["hash-a"]), "parser-v1");

    expect(result.unchanged).toBe(true);
    expect(requests).toEqual([{
      page: 0,
      etag: "etag-0",
      lastModified: null,
      rows: WHOLE_PUBLICATION_ROWS,
    }]);
  });

  it("skips processing when a server ignores validators but returns the same content", async () => {
    const requests: PageFetchRequest[] = [];
    const result = await fetchPublicationContent(async (request) => {
      requests.push(request);
      return {
        notModified: false,
        page: page(items.length, items),
        contentHash: "hash-a",
        etag: "etag-0",
        lastModified: null,
      };
    }, stored(1, ["hash-a"]), "parser-v1");

    expect(result.unchanged).toBe(true);
    expect(requests).toHaveLength(1);
  });

  it("reprocesses changed content and returns a complete snapshot", async () => {
    const result = await fetchPublicationContent(async (request) => {
      if (request.page > 0) throw new Error("unexpected page");
      return {
        notModified: false,
        page: page(items.length, items),
        contentHash: "hash-b",
        etag: "etag-b",
        lastModified: null,
      };
    }, stored(1, ["hash-a"]), "parser-v1");

    expect(result.unchanged).toBe(false);
    if (!result.unchanged) {
      expect(result.snapshot.items).toHaveLength(items.length);
      expect(result.snapshot.pages[0]?.etag).toBe("etag-b");
    }
  });

  it("falls back to full pagination after a mixed 304 and changed page", async () => {
    const requests: PageFetchRequest[] = [];
    const result = await fetchPublicationContent(async (request) => {
      requests.push(request);
      if (request.page === 0 && request.etag !== null) {
        return { notModified: true, etag: request.etag, lastModified: null };
      }
      if (request.page === 1 && request.etag !== null) {
        return {
          notModified: false,
          page: page(items.length, items.slice(2)),
          contentHash: "hash-b1",
          etag: "etag-1",
          lastModified: null,
        };
      }
      return {
        notModified: false,
        page: page(items.length, request.page === 0 ? items.slice(0, 2) : items.slice(2)),
        contentHash: `full-${request.page}`,
        etag: `new-${request.page}`,
        lastModified: null,
      };
    }, stored(2, ["hash-a0", "hash-a1"]), "parser-v1");

    expect(result.unchanged).toBe(false);
    expect(requests.map((request) => `${request.page}:${request.etag ?? "none"}`)).toEqual([
      "0:etag-0",
      "1:etag-1",
      "0:none",
      "0:none",
      "1:none",
    ]);
    if (!result.unchanged) expect(result.snapshot.pageCount).toBe(2);
  });

  it("fetches a publication in one internally consistent response", async () => {
    const requests: PageFetchRequest[] = [];
    const result = await fetchPublicationContent(async (request) => {
      requests.push(request);
      return {
        notModified: false,
        page: page(items.length, items),
        contentHash: "whole-publication",
        etag: "whole-etag",
        lastModified: null,
      };
    }, null, "parser-v1");

    expect(requests).toEqual([{
      page: 0,
      etag: null,
      lastModified: null,
      rows: WHOLE_PUBLICATION_ROWS,
    }]);
    expect(result.unchanged).toBe(false);
    if (!result.unchanged) {
      expect(result.snapshot.items).toHaveLength(items.length);
      expect(result.snapshot.pageCount).toBe(1);
      expect(result.snapshot.pages).toEqual([{
        contentHash: "whole-publication",
        etag: "whole-etag",
        lastModified: null,
      }]);
    }
  });

  it("falls back to guarded pagination if one response does not cover item_found", async () => {
    const requests: PageFetchRequest[] = [];
    const result = await fetchPublicationContent(async (request) => {
      requests.push(request);
      return {
        notModified: false,
        page: page(
          items.length,
          request.rows === WHOLE_PUBLICATION_ROWS
            ? items.slice(0, 2)
            : request.page === 0 ? items.slice(0, 2) : items.slice(2),
        ),
        contentHash: `page-${request.page}`,
        etag: null,
        lastModified: null,
      };
    }, null, "parser-v1");

    expect(requests.map((request) => `${request.page}:${request.rows ?? "default"}`)).toEqual([
      `0:${WHOLE_PUBLICATION_ROWS}`,
      "0:default",
      "1:default",
    ]);
    expect(result.unchanged).toBe(false);
    if (!result.unchanged) expect(result.snapshot.pageCount).toBe(2);
  });

  it("retries full pagination after item_found changes between pages", async () => {
    const requests: number[] = [];
    let completeAttempts = 0;
    const result = await fetchPublicationContent(async (request) => {
      if (request.rows !== undefined) {
        return {
          notModified: false,
          page: page(items.length, []),
          contentHash: "single-probe",
          etag: null,
          lastModified: null,
        };
      }
      requests.push(request.page);
      if (request.page === 0) {
        completeAttempts += 1;
        return {
          notModified: false,
          page: page(items.length, items.slice(0, 2)),
          contentHash: "attempt-first",
          etag: null,
          lastModified: null,
        };
      }
      return {
        notModified: false,
        page: page(
          completeAttempts === 1 ? items.length + 1 : items.length,
          items.slice(2),
        ),
        contentHash: "attempt-second",
        etag: null,
        lastModified: null,
      };
    }, null, "parser-v1");

    expect(result.unchanged).toBe(false);
    expect(requests).toEqual([0, 1, 0, 1]);
    if (!result.unchanged) {
      expect(result.snapshot.items).toHaveLength(items.length);
      expect(result.snapshot.itemFound).toBe(items.length);
    }
  });

  it("fails after bounded pagination retries instead of checkpointing partial content", async () => {
    const requests: number[] = [];
    await expect(fetchPublicationContent(async (request) => {
      if (request.rows !== undefined) {
        return {
          notModified: false,
          page: page(items.length, []),
          contentHash: "single-probe",
          etag: null,
          lastModified: null,
        };
      }
      requests.push(request.page);
      return {
        notModified: false,
        page: page(
          request.page === 0 ? items.length : items.length + 1,
          request.page === 0 ? items.slice(0, 2) : items.slice(2),
        ),
        contentHash: `attempt-${request.page}`,
        etag: null,
        lastModified: null,
      };
    }, null, "parser-v1")).rejects.toThrow("item_found changed during pagination");
    expect(requests).toEqual([0, 1, 0, 1, 0, 1]);
  });
});
