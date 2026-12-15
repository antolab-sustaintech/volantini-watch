import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sql } from "postgres";
import {
  createCriteriaWatch,
  createExactWatch,
  decideIdentity,
  deleteWatch,
  getWatch,
  listIdentityCandidates,
  listWatches,
  markWatchPurchased,
  matchForCallback,
  cancelProfileDeletion,
  confirmProfileDeletion,
  profileByTelegramId,
  requestProfileDeletion,
  setChainExclusion,
  setProfileCap,
  setProfileRadius,
  setWatchPreference,
  setWatchStatus,
  startOwner,
  updateWatchOptions,
} from "./owner-repository.js";
import { createTestDatabase, type TestDatabase } from "./test-utils.js";

const testUrl = process.env.TEST_DATABASE_URL;
const describeDatabase = testUrl ? describe : describe.skip;
let database: TestDatabase;
let sql: Sql;
let historicalOfferId: string;
let historicalAliasId: string;

const exactInput = {
  category: "Synthetic category",
  brand: "Synthetic brand",
  productLine: "Synthetic line",
  variant: "Synthetic variant",
  facets: { organic: false },
  comparisonUnit: "eur_per_kg" as const,
};

async function owner(telegramUserId: string) {
  const profile = await startOwner(sql, {
    telegramUserId,
    telegramChatId: telegramUserId,
    ownerTelegramId: telegramUserId,
  });
  if (!profile) throw new Error("Owner was not created");
  return profile;
}

describeDatabase("owner repository and M2 migration", () => {
  beforeAll(async () => {
    database = await createTestDatabase(testUrl!);
    sql = database.sql;
    await database.migrate("0001_foundation.sql");
    await sql`insert into sources (id, terms_status) values ('test-source', 'terms_not_found')`;
    const [store] = await sql<{ id: string }[]>`
      insert into stores (source_id, external_id, name, lat, lon)
      values ('test-source', 'TEST', 'Synthetic store', 45, 9) returning id
    `;
    const [publication] = await sql<{ id: string }[]>`
      insert into publications (source_id, store_id, external_id, title, source_url)
      values ('test-source', ${store!.id}, 'history', 'Synthetic publication', 'https://example.invalid/history')
      returning id
    `;
    const [offer] = await sql<{ id: string }[]>`
      insert into offers (
        publication_id, source_offer_id, product_code, raw_title, base_price_cents, offer_key
      ) values (
        ${publication!.id}, 'historical-item', 'SYN-1', 'Synthetic historical product 500 g', 100, 'historical-key'
      ) returning id
    `;
    historicalOfferId = offer!.id;
    await database.migrate();
    await sql`insert into cap_centroids (cap, lat, lon) values ('00000', 45, 9)`;
    const [alias] = await sql<{ id: string }[]>`select id from product_aliases where product_code = 'SYN-1'`;
    historicalAliasId = alias!.id;
  });

  afterAll(async () => {
    await database?.close();
  });

  it("preserves M1 offer history and backfills unresolved aliases", async () => {
    const [offer] = await sql<{
      id: string;
      raw_title: string;
      offer_key: string;
      product_alias_id: string;
      channel: string;
    }[]>`select id, raw_title, offer_key, product_alias_id, channel from offers where id = ${historicalOfferId}`;
    expect(offer).toMatchObject({
      id: historicalOfferId,
      raw_title: "Synthetic historical product 500 g",
      offer_key: "historical-key",
      product_alias_id: historicalAliasId,
      channel: "in_store",
    });
    const [alias] = await sql<{ product_id: string | null }[]>`
      select product_id from product_aliases where id = ${historicalAliasId}
    `;
    expect(alias?.product_id).toBeNull();
  });

  it("onboards only the configured owner and updates CAP/radius", async () => {
    expect(await startOwner(sql, {
      telegramUserId: " stranger ",
      telegramChatId: "stranger",
      ownerTelegramId: "1001",
    })).toBeNull();
    const profile = await owner("1001");
    expect((await setProfileCap(sql, profile.id, "00000"))?.cap).toBe("00000");
    expect(await setProfileCap(sql, profile.id, "99999")).toBeNull();
    expect((await setProfileRadius(sql, profile.id, 17.5))?.radiusKm).toBe(17.5);
    expect((await profileByTelegramId(sql, "1001"))?.id).toBe(profile.id);
  });

  it("supports exact, brand, generic watch lifecycle and explicit user scoping", async () => {
    const first = await owner("1002");
    const second = await owner("1003");
    const exact = await createExactWatch(sql, first.id, exactInput);
    const brand = await createCriteriaWatch(sql, first.id, {
      matchBasis: "brand",
      category: "Synthetic category",
      brand: "Synthetic brand",
      facets: {},
      comparisonUnit: "eur_per_kg",
    });
    const generic = await createCriteriaWatch(sql, first.id, {
      matchBasis: "generic",
      category: "Synthetic category",
      brand: null,
      facets: {},
      comparisonUnit: "eur_per_kg",
    });
    expect(exact.productId).not.toBeNull();
    expect(brand.discoveryPolicy).toBe("curated");
    expect(generic.discoveryPolicy).toBe("open");
    expect(await listWatches(sql, first.id)).toHaveLength(3);
    expect(await listWatches(sql, second.id)).toHaveLength(0);
    expect(await getWatch(sql, second.id, exact.id)).toBeNull();
    expect(await setWatchStatus(sql, second.id, exact.id, "paused")).toBeNull();
    expect((await setWatchStatus(sql, first.id, exact.id, "paused"))?.status).toBe("paused");
    expect((await setWatchStatus(sql, first.id, exact.id, "active"))?.status).toBe("active");
    expect((await updateWatchOptions(sql, first.id, exact.id, {
      ...exact,
      recurrence: "one_time",
      targetUnitPrice: 1.5,
      targetBehavior: "hard",
      locationMode: "anywhere",
    }))?.targetBehavior).toBe("hard");
    expect(await markWatchPurchased(sql, first.id, exact.id)).toBe(true);
    expect((await getWatch(sql, first.id, exact.id))?.status).toBe("closed");
    expect(await setWatchStatus(sql, first.id, exact.id, "active")).toBeNull();
    expect(await deleteWatch(sql, second.id, brand.id)).toBe(false);
    expect(await deleteWatch(sql, first.id, brand.id)).toBe(true);
    await setChainExclusion(sql, first.id, "test-source", true);
    await expect(setChainExclusion(sql, second.id, "test-source", true, generic.id)).rejects.toThrow("Watch not found");
    expect(await setWatchStatus(sql, second.id, generic.id, "paused")).toBeNull();
  });

  it("keeps identity verification and preferences separate", async () => {
    const profile = await owner("1004");
    const watch = await createExactWatch(sql, profile.id, {
      ...exactInput,
      variant: "Another synthetic variant",
    });
    await sql`
      insert into watch_matches (user_id, watch_id, offer_id, outcome, evidence_code)
      values (${profile.id}, ${watch.id}, ${historicalOfferId}, 'needs_verification', 'fuzzy_candidate')
    `;
    await decideIdentity(sql, profile.id, watch.id, historicalAliasId, "confirmed");
    const [alias] = await sql<{ product_id: string }[]>`
      select product_id from product_aliases where id = ${historicalAliasId}
    `;
    expect(alias?.product_id).toBe(watch.productId);
    const [match] = await sql<{ outcome: string }[]>`
      select outcome from watch_matches where watch_id = ${watch.id} and user_id = ${profile.id}
    `;
    expect(match?.outcome).toBe("direct");
    await setWatchPreference(sql, profile.id, watch.id, { productId: watch.productId! }, "reject");
    await setWatchPreference(sql, profile.id, watch.id, { productId: watch.productId! }, "keep");
    const [preference] = await sql<{ decision: string }[]>`
      select decision from watch_preferences where watch_id = ${watch.id} and user_id = ${profile.id}
    `;
    expect(preference?.decision).toBe("keep");
    const [identity] = await sql<{ decision: string }[]>`
      select decision from watch_identity_decisions where watch_id = ${watch.id} and user_id = ${profile.id}
    `;
    expect(identity?.decision).toBe("confirmed");
  });

  it("lists only the user's current unresolved exact candidates and rejects stale callbacks", async () => {
    const profile = await owner("1006");
    const other = await owner("1007");
    const watch = await createExactWatch(sql, profile.id, {
      ...exactInput,
      productLine: "Candidate review line",
    });
    const [match] = await sql<{ id: string }[]>`
      insert into watch_matches (user_id, watch_id, offer_id, outcome, evidence_code)
      values (${profile.id}, ${watch.id}, ${historicalOfferId}, 'needs_verification', 'synthetic_candidate')
      returning id
    `;
    const candidates = await listIdentityCandidates(sql, profile.id, "2026-12-14");
    expect(candidates.total).toBe(1);
    expect(candidates.items[0]).toMatchObject({
      matchId: match!.id,
      watchId: watch.id,
      productLine: "Candidate review line",
      rawTitle: "Synthetic historical product 500 g",
    });
    expect((await listIdentityCandidates(sql, other.id, "2026-12-14")).total).toBe(0);
    expect((await matchForCallback(sql, profile.id, match!.id))?.id).toBe(match!.id);

    await setWatchStatus(sql, profile.id, watch.id, "paused");
    expect(await matchForCallback(sql, profile.id, match!.id)).toBeNull();
    expect((await listIdentityCandidates(sql, profile.id, "2026-12-14")).total).toBe(0);
    await setWatchStatus(sql, profile.id, watch.id, "active");

    const [expiredOffer] = await sql<{ id: string }[]>`
      insert into offers (
        publication_id, product_alias_id, source_offer_id, product_code, raw_title,
        base_price_cents, offer_key, valid_from, valid_to
      )
      select publication.id, ${historicalAliasId}, 'expired-item', 'SYN-EXPIRED',
        'Synthetic expired candidate', 100, 'expired-candidate-key', '2000-01-01', '2000-01-02'
      from publications publication
      where publication.source_url = 'https://example.invalid/history'
      returning id
    `;
    const [expiredMatch] = await sql<{ id: string }[]>`
      insert into watch_matches (user_id, watch_id, offer_id, outcome, evidence_code)
      values (${profile.id}, ${watch.id}, ${expiredOffer!.id}, 'needs_verification', 'synthetic_expired')
      returning id
    `;
    expect(await matchForCallback(sql, profile.id, expiredMatch!.id)).toBeNull();
    expect((await listIdentityCandidates(sql, profile.id, "2026-12-14")).total).toBe(1);
  });

  it("deletes private data while retaining shared commercial facts", async () => {
    const profile = await owner("1005");
    const watch = await createExactWatch(sql, profile.id, {
      ...exactInput,
      productLine: "Deletion test line",
    });
    await sql`
      insert into processed_telegram_updates (
        update_id, user_id, response_kind, response_text, response_inline_keyboard
      ) values (987654321, ${profile.id}, 'message', 'Synthetic private response', '[]'::jsonb)
    `;
    const staleToken = await requestProfileDeletion(sql, profile.id);
    const cancelledToken = await requestProfileDeletion(sql, profile.id);
    expect(staleToken).not.toBe(cancelledToken);
    expect(await confirmProfileDeletion(sql, profile.id, staleToken!)).toBe(false);
    expect(await cancelProfileDeletion(sql, profile.id, cancelledToken!)).toBe(true);
    const expiredToken = await requestProfileDeletion(sql, profile.id);
    await sql`update profiles set deletion_requested_at = deletion_requested_at - interval '20 minutes' where id = ${profile.id}`;
    expect(await confirmProfileDeletion(sql, profile.id, expiredToken!)).toBe(false);
    const token = await requestProfileDeletion(sql, profile.id);
    expect(await confirmProfileDeletion(sql, profile.id, token!)).toBe(true);
    expect(await confirmProfileDeletion(sql, profile.id, token!)).toBe(false);
    expect(await getWatch(sql, profile.id, watch.id)).toBeNull();
    const [processed] = await sql<{
      update_id: string;
      user_id: string | null;
      response_text: string | null;
      response_inline_keyboard: unknown;
    }[]>`
      select update_id::text, user_id, response_text, response_inline_keyboard
      from processed_telegram_updates where update_id = 987654321
    `;
    expect(processed).toEqual({
      update_id: "987654321",
      user_id: null,
      response_text: null,
      response_inline_keyboard: null,
    });
    const [product] = await sql<{ id: string }[]>`select id from products where id = ${watch.productId}`;
    expect(product?.id).toBe(watch.productId);
    const [offer] = await sql<{ id: string }[]>`select id from offers where id = ${historicalOfferId}`;
    expect(offer?.id).toBe(historicalOfferId);
    const recreated = await owner("1005");
    expect(await confirmProfileDeletion(sql, recreated.id, token!)).toBe(false);
  });

  it("enables RLS on every table without public policies", async () => {
    const unprotected = await sql<{ tablename: string }[]>`
      select tablename from pg_tables
      where schemaname = ${database.schema} and rowsecurity = false
    `;
    expect(unprotected).toEqual([]);
    const policies = await sql<{ policyname: string }[]>`
      select policyname from pg_policies where schemaname = ${database.schema}
    `;
    expect(policies).toEqual([]);
  });
});
