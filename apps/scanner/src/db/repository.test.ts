import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { migrateDatabase } from "./migrate.js";
import {
  ensureSource,
  markPublicationContentVerified,
  readPublicationContent,
  recordOffer,
  savePublicationContent,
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
