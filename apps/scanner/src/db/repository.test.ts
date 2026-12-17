import { randomUUID } from "node:crypto";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { migrateDatabase } from "./migrate.js";
import {
  configureSource,
  ensureSource,
  markPublicationContentVerified,
  persistChangedPublication,
  readPublicationContent,
  recordOffer,
  recordOffers,
  savePublicationContent,
  startSourceCheck,
  touchPublicationOffers,
  upsertPublication,
  upsertStore,
  type OfferRecord,
} from "./repository.js";

const testUrl = process.env.TEST_DATABASE_URL;
const describeDatabase = testUrl ? describe : describe.skip;
let sql: Sql;
let publicationId: string;
let storeId: string;
let offer: OfferRecord;

function assertTestDatabase(url: string): void {
  const name = new URL(url).pathname.toLowerCase();
  if (!name.includes("test")) throw new Error("TEST_DATABASE_URL must identify a test database");
}

function publicationContent(
  publication: string,
  hash: string,
  accepted = 1,
) {
  return {
    publicationId: publication,
    parserVersion: "parser-v1",
    contentHash: hash,
    itemFound: accepted,
    acceptedCount: accepted,
    rejectedCount: 0,
    ignoredCount: 0,
    pageCount: 1,
    pages: [{ contentHash: `${hash}-page`, etag: `"${hash}"`, lastModified: null }],
  };
}

describeDatabase("PostgreSQL repository idempotency", () => {
  beforeAll(async () => {
    assertTestDatabase(testUrl!);
    sql = postgres(testUrl!, { max: 1, prepare: false });
    await migrateDatabase(sql);
    await migrateDatabase(sql);
  });

  beforeEach(async () => {
    await sql`delete from offers`;
    await sql`delete from profiles`;
    await sql`delete from product_aliases`;
    await sql`delete from products`;
    await sql`delete from publication_runs`;
    await sql`delete from source_checks`;
    await sql`delete from publications`;
    await sql`delete from stores`;
    await sql`delete from sources`;
    await ensureSource(sql, "pilot-chain");
    storeId = await upsertStore(sql, {
      sourceId: "pilot-chain",
      externalId: "AAA",
      name: "Synthetic store",
      description: null,
      city: "Synthetic city",
      province: "AA",
      cap: "00000",
      lat: 0,
      lon: 0,
      isClosed: false,
    });
    publicationId = await upsertPublication(sql, {
      sourceId: "pilot-chain",
      storeId,
      externalId: "synthetic-publication",
      slug: "synthetic",
      title: "Synthetic publication",
      sourceUrl: "https://example.invalid/publication",
      validFrom: "2027-01-07",
      validTo: "2027-01-13",
    });
    offer = {
      publicationId,
      storeId,
      sourceOfferId: "synthetic-offer",
      productCode: "SYN0001",
      rawTitle: "Synthetic pasta 500 g",
      basePriceCents: 120,
      promoPriceCents: 90,
      effectiveTotalPriceCents: 90,
      originalTotalPriceCents: 120,
      effectiveUnitPrice: 1.8,
      unitPriceUnit: "eur_per_kg",
      quantity: 500,
      quantityUnit: "g",
      packCount: 1,
      totalBaseQuantity: 500,
      mechanicCode: "M002",
      paidQuantity: 1,
      receivedQuantity: 1,
      isOrganic: false,
      isWholemeal: false,
      conditions: [],
      validFrom: "2027-01-07",
      validTo: "2027-01-13",
      offerKey: "stable-offer-key",
    };
  });

  afterAll(async () => {
    await sql?.end();
  });

  it("records an unchanged offer only once across ordinary reruns", async () => {
    expect(await recordOffer(sql, offer)).toBe("inserted");
    expect(await recordOffer(sql, offer)).toBe("seen");
    const [row] = await sql<{ count: number }[]>`select count(*)::int as count from offers`;
    expect(row?.count).toBe(1);
    const [scope] = await sql<{ count: number }[]>`select count(*)::int as count from offer_stores`;
    expect(scope?.count).toBe(1);
  });

  it("keeps a new offer version when price history changes", async () => {
    await recordOffer(sql, offer);
    await recordOffer(sql, {
      ...offer,
      promoPriceCents: 80,
      effectiveTotalPriceCents: 80,
      effectiveUnitPrice: 1.6,
      offerKey: "lower-price-offer-key",
    });
    const [row] = await sql<{ count: number }[]>`select count(*)::int as count from offers`;
    expect(row?.count).toBe(2);
  });

  it("relinks a changed source title as a new offer version without reusing its old alias", async () => {
    await recordOffer(sql, offer);
    const [oldAlias] = await sql<{ id: string }[]>`select id from product_aliases where raw_title = ${offer.rawTitle}`;
    expect(await recordOffer(sql, { ...offer, rawTitle: "Synthetic pasta different formulation 500 g" })).toBe("inserted");
    expect(await recordOffer(sql, { ...offer, rawTitle: "Synthetic pasta different formulation 500 g" })).toBe("seen");
    const rows = await sql<{ raw_title: string; product_alias_id: string; is_superseded: boolean }[]>`
      select raw_title, product_alias_id, is_superseded from offers order by raw_title
    `;
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.product_alias_id)).toContain(oldAlias!.id);
    expect(new Set(rows.map((row) => row.product_alias_id)).size).toBe(2);
    expect(rows.find((row) => row.raw_title === offer.rawTitle)?.is_superseded).toBe(true);
    expect(rows.find((row) => row.raw_title !== offer.rawTitle)?.is_superseded).toBe(false);
    const [newAlias] = await sql<{ product_id: string | null }[]>`
      select product_id from product_aliases where raw_title = 'Synthetic pasta different formulation 500 g'
    `;
    expect(newAlias?.product_id).toBeNull();
    expect(await recordOffer(sql, offer)).toBe("seen");
    const reverted = await sql<{ raw_title: string; is_superseded: boolean }[]>`
      select raw_title, is_superseded from offers order by raw_title
    `;
    expect(reverted.find((row) => row.raw_title === offer.rawTitle)?.is_superseded).toBe(false);
    expect(reverted.find((row) => row.raw_title !== offer.rawTitle)?.is_superseded).toBe(true);
  });

  it("stores content identity and HTTP validators without storing source content", async () => {
    await savePublicationContent(sql, {
      publicationId,
      parserVersion: "parser-v1",
      contentHash: "combined-hash",
      itemFound: 2,
      acceptedCount: 2,
      rejectedCount: 0,
      ignoredCount: 1,
      pageCount: 2,
      pages: [
        { contentHash: "page-a", etag: '"a"', lastModified: null },
        { contentHash: "page-b", etag: null, lastModified: "Mon, 14 Dec 2026 05:30:00 GMT" },
      ],
    });
    const loaded = await readPublicationContent(sql, publicationId);
    expect(loaded).toMatchObject({
      publicationId,
      parserVersion: "parser-v1",
      contentHash: "combined-hash",
      pageCount: 2,
      pages: [
        { contentHash: "page-a", etag: '"a"', lastModified: null },
        { contentHash: "page-b", etag: null, lastModified: "Mon, 14 Dec 2026 05:30:00 GMT" },
      ],
    });
    await savePublicationContent(sql, {
      publicationId,
      parserVersion: "parser-v1",
      contentHash: "new-hash",
      itemFound: 1,
      acceptedCount: 1,
      rejectedCount: 0,
      ignoredCount: 0,
      pageCount: 1,
      pages: [{ contentHash: "page-c", etag: '"c"', lastModified: null }],
    });
    expect((await readPublicationContent(sql, publicationId))?.pages).toHaveLength(1);
    await markPublicationContentVerified(sql, publicationId);
    await recordOffer(sql, offer);
    const before = await sql<{ last_seen: Date }[]>`select last_seen from offers`;
    await touchPublicationOffers(sql, publicationId);
    const after = await sql<{ last_seen: Date }[]>`select last_seen from offers`;
    expect(after[0]!.last_seen.getTime()).toBeGreaterThanOrEqual(before[0]!.last_seen.getTime());
  });

  it("scopes publication source URL uniqueness to the store", async () => {
    const secondStoreId = await upsertStore(sql, {
      sourceId: "pilot-chain",
      externalId: "BBB",
      name: "Second synthetic store",
      description: null,
      city: "Synthetic city",
      province: "AA",
      cap: "00000",
      lat: 0,
      lon: 0,
      isClosed: false,
    });
    const secondPublicationId = await upsertPublication(sql, {
      sourceId: "pilot-chain",
      storeId: secondStoreId,
      externalId: "synthetic-publication",
      slug: "synthetic",
      title: "Synthetic publication",
      sourceUrl: "https://example.invalid/publication",
      validFrom: "2027-01-07",
      validTo: "2027-01-13",
    });
    expect(secondPublicationId).not.toBe(publicationId);

    await expect(upsertPublication(sql, {
      sourceId: "pilot-chain",
      storeId,
      externalId: "synthetic-other-publication",
      slug: "synthetic-other",
      title: "Synthetic other publication",
      sourceUrl: "https://example.invalid/publication",
      validFrom: "2027-01-07",
      validTo: "2027-01-13",
    })).rejects.toThrow("publications_store_source_url_key");
  });

  it("persists a changed publication and completion checkpoint atomically", async () => {
    const checkId = await startSourceCheck(sql, "pilot-chain");
    const content = publicationContent(publicationId, "batch-hash");

    expect(await persistChangedPublication(sql, {
      publicationId,
      offers: [offer, offer],
      run: {
        checkId,
        publicationId,
        status: "ok",
        pagesRead: 1,
        itemCount: 1,
        rejectedCount: 0,
        errorSummary: null,
      },
      content,
    })).toEqual({ inserted: 1, seen: 1 });

    const [offerCount] = await sql<{ count: number }[]>`select count(*)::int as count from offers`;
    const [aliasCount] = await sql<{ count: number }[]>`select count(*)::int as count from product_aliases`;
    const [scopeCount] = await sql<{ count: number }[]>`select count(*)::int as count from offer_stores`;
    expect(offerCount?.count).toBe(1);
    expect(aliasCount?.count).toBe(1);
    expect(scopeCount?.count).toBe(1);
    expect((await readPublicationContent(sql, publicationId))?.contentHash).toBe("batch-hash");
    const [run] = await sql<{ status: string }[]>`
      select status from publication_runs where check_id = ${checkId} and publication_id = ${publicationId}
    `;
    expect(run?.status).toBe("ok");

    expect(await persistChangedPublication(sql, {
      publicationId,
      offers: [offer, offer],
      run: {
        checkId,
        publicationId,
        status: "ok",
        pagesRead: 1,
        itemCount: 1,
        rejectedCount: 0,
        errorSummary: null,
      },
      content,
    })).toEqual({ inserted: 0, seen: 2 });
    const [afterRerun] = await sql<{ count: number }[]>`select count(*)::int as count from offers`;
    expect(afterRerun?.count).toBe(1);
  });

  it("keeps the first normalized title variant while retaining every alias", async () => {
    await recordOffer(sql, offer);
    const composed = { ...offer, rawTitle: "Synthetic pasta café 500 g" };
    const decomposed = { ...offer, rawTitle: "Synthetic pasta cafe\u0301 500 g" };
    const checkId = await startSourceCheck(sql, "pilot-chain");

    expect(await persistChangedPublication(sql, {
      publicationId,
      offers: [composed, decomposed],
      run: {
        checkId,
        publicationId,
        status: "ok",
        pagesRead: 1,
        itemCount: 2,
        rejectedCount: 0,
        errorSummary: null,
      },
      content: publicationContent(publicationId, "title-collision", 2),
    })).toEqual({ inserted: 1, seen: 1 });

    const offers = await sql<{ raw_title: string; is_superseded: boolean; product_alias_id: string }[]>`
      select raw_title, is_superseded, product_alias_id from offers order by raw_title
    `;
    expect(offers).toHaveLength(2);
    expect(offers.find((row) => row.raw_title === offer.rawTitle)?.is_superseded).toBe(true);
    const variant = offers.find((row) => row.raw_title === composed.rawTitle);
    expect(variant?.is_superseded).toBe(false);
    const aliases = await sql<{ id: string; raw_title: string }[]>`
      select id, raw_title from product_aliases where product_code = ${offer.productCode}
    `;
    expect(aliases).toHaveLength(3);
    expect(aliases.find((row) => row.raw_title === decomposed.rawTitle)).toBeDefined();
    expect(variant?.product_alias_id).toBe(
      aliases.find((row) => row.raw_title === composed.rawTitle)?.id,
    );
  });

  it("can checkpoint a publication with zero accepted offers", async () => {
    const checkId = await startSourceCheck(sql, "pilot-chain");
    expect(await persistChangedPublication(sql, {
      publicationId,
      offers: [],
      run: {
        checkId,
        publicationId,
        status: "ok",
        pagesRead: 1,
        itemCount: 0,
        rejectedCount: 0,
        errorSummary: null,
      },
      content: publicationContent(publicationId, "empty-publication", 0),
    })).toEqual({ inserted: 0, seen: 0 });
    expect((await readPublicationContent(sql, publicationId))?.acceptedCount).toBe(0);
    const [run] = await sql<{ status: string }[]>`
      select status from publication_runs where check_id = ${checkId} and publication_id = ${publicationId}
    `;
    expect(run?.status).toBe("ok");
  });

  it("rolls back a failed publication batch and preserves the previous checkpoint", async () => {
    const firstCheckId = await startSourceCheck(sql, "pilot-chain");
    const firstContent = publicationContent(publicationId, "before-failure");
    await persistChangedPublication(sql, {
      publicationId,
      offers: [offer],
      run: {
        checkId: firstCheckId,
        publicationId,
        status: "ok",
        pagesRead: 1,
        itemCount: 1,
        rejectedCount: 0,
        errorSummary: null,
      },
      content: firstContent,
    });

    const changed = { ...offer, rawTitle: "Synthetic rolled back title" };
    await expect(persistChangedPublication(sql, {
      publicationId,
      offers: [changed],
      run: {
        checkId: randomUUID(),
        publicationId,
        status: "partial",
        pagesRead: 1,
        itemCount: 1,
        rejectedCount: 0,
        errorSummary: null,
      },
      content: publicationContent(publicationId, "after-failure"),
    })).rejects.toThrow();

    const rows = await sql<{ raw_title: string }[]>`select raw_title from offers`;
    expect(rows).toEqual([{ raw_title: offer.rawTitle }]);
    const [aliasCount] = await sql<{ count: number }[]>`select count(*)::int as count from product_aliases`;
    const [scopeCount] = await sql<{ count: number }[]>`select count(*)::int as count from offer_stores`;
    expect(aliasCount?.count).toBe(1);
    expect(scopeCount?.count).toBe(1);
    expect((await readPublicationContent(sql, publicationId))?.contentHash).toBe("before-failure");

    await sql`delete from offer_stores`;
    const retryCheckId = await startSourceCheck(sql, "pilot-chain");
    const newOffer = {
      ...offer,
      sourceOfferId: "synthetic-offer-2",
      productCode: "SYN0002",
      rawTitle: "Synthetic other 500 g",
      offerKey: "synthetic-offer-key-2",
    };
    expect(await persistChangedPublication(sql, {
      publicationId,
      offers: [offer, newOffer],
      run: {
        checkId: retryCheckId,
        publicationId,
        status: "ok",
        pagesRead: 1,
        itemCount: 2,
        rejectedCount: 0,
        errorSummary: null,
      },
      content: publicationContent(publicationId, "after-retry", 2),
    })).toEqual({ inserted: 1, seen: 1 });
    const [afterRetryScopeCount] = await sql<{ count: number }[]>`
      select count(*)::int as count from offer_stores
    `;
    expect(afterRetryScopeCount?.count).toBe(2);
    expect((await readPublicationContent(sql, publicationId))?.contentHash).toBe("after-retry");
  });

  it("serializes concurrent publication batches without duplicate rows", async () => {
    const secondSql = postgres(testUrl!, { max: 1, prepare: false });
    try {
      const secondOffer = {
        ...offer,
        sourceOfferId: "synthetic-offer-2",
        productCode: "SYN0002",
        rawTitle: "Synthetic other 500 g",
        offerKey: "synthetic-offer-key-2",
      };
      const [first, second] = await Promise.all([
        recordOffers(sql, [offer, secondOffer]),
        recordOffers(secondSql, [offer, secondOffer]),
      ]);
      expect(first.inserted + second.inserted).toBe(2);
      expect(first.seen + second.seen).toBe(2);
      const [offerCount] = await sql<{ count: number }[]>`select count(*)::int as count from offers`;
      const [aliasCount] = await sql<{ count: number }[]>`select count(*)::int as count from product_aliases`;
      const [scopeCount] = await sql<{ count: number }[]>`select count(*)::int as count from offer_stores`;
      expect(offerCount?.count).toBe(2);
      expect(aliasCount?.count).toBe(2);
      expect(scopeCount?.count).toBe(2);
    } finally {
      await secondSql.end();
    }
  });

  it("batches publications larger than the chunk boundary", async () => {
    const checkId = await startSourceCheck(sql, "pilot-chain");
    const offers = Array.from({ length: 501 }, (_, index) => ({
      ...offer,
      sourceOfferId: `offer-${index}`,
      productCode: `SYN${index}`,
      rawTitle: `Synthetic product ${index}`,
      offerKey: `synthetic-offer-key-${index}`,
    }));
    expect(await persistChangedPublication(sql, {
      publicationId,
      offers,
      run: {
        checkId,
        publicationId,
        status: "ok",
        pagesRead: 1,
        itemCount: offers.length,
        rejectedCount: 0,
        errorSummary: null,
      },
      content: publicationContent(publicationId, "large-publication", offers.length),
    })).toEqual({ inserted: 501, seen: 0 });
    const [offerCount] = await sql<{ count: number }[]>`select count(*)::int as count from offers`;
    const [aliasCount] = await sql<{ count: number }[]>`select count(*)::int as count from product_aliases`;
    const [scopeCount] = await sql<{ count: number }[]>`select count(*)::int as count from offer_stores`;
    expect(offerCount?.count).toBe(501);
    expect(aliasCount?.count).toBe(501);
    expect(scopeCount?.count).toBe(501);
  });

  it("persists a supermarket display name and preserves it when omitted", async () => {
    const input = {
      sourceId: "pilot-chain",
      baseUrl: "https://source.invalid",
      termsStatus: "terms_not_found" as const,
      enabled: true,
    };
    await configureSource(sql, { ...input, displayName: "Synthetic market" });
    const [named] = await sql<{ display_name: string | null }[]>`
      select display_name from sources where id = 'pilot-chain'
    `;
    expect(named?.display_name).toBe("Synthetic market");

    await configureSource(sql, input);
    const [preserved] = await sql<{ display_name: string | null }[]>`
      select display_name from sources where id = 'pilot-chain'
    `;
    expect(preserved?.display_name).toBe("Synthetic market");
  });

  it("enables RLS without creating public policies", async () => {
    const rows = await sql<{ schemaname: string; tablename: string; policyname: string }[]>`
      select schemaname, tablename, policyname from pg_policies where schemaname = 'public'
    `;
    expect(rows).toEqual([]);
    const unprotected = await sql<{ tablename: string }[]>`
      select tablename from pg_tables
      where schemaname = 'public' and rowsecurity = false
    `;
    expect(unprotected).toEqual([]);
  });
});
