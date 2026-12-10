import { describe, expect, it } from "vitest";
import { canonicalOfferIdentity } from "./offer-identity.js";
import type { OfferIdentityInput } from "./offer-identity.js";

function input(overrides: Partial<OfferIdentityInput> = {}): OfferIdentityInput {
  return {
    sourceId: "source-a",
    storeId: "store-001",
    productCode: "product-abc",
    channel: "in_store",
    basePriceCents: 199,
    promotionalPriceCents: 149,
    mechanicCode: "M002",
    paidQuantity: 1,
    freeQuantity: 0,
    receivedQuantity: 1,
    validFrom: "2026-12-10",
    validTo: "2026-12-16",
    ...overrides,
  };
}

describe("canonicalOfferIdentity", () => {
  it("is deterministic for identical commercial facts", () => {
    expect(canonicalOfferIdentity(input())).toBe(canonicalOfferIdentity(input()));
  });

  it("does not depend on object property insertion order", () => {
    const value = input();
    const reversed: OfferIdentityInput = {
      validTo: value.validTo,
      validFrom: value.validFrom,
      receivedQuantity: value.receivedQuantity,
      freeQuantity: value.freeQuantity,
      paidQuantity: value.paidQuantity,
      mechanicCode: value.mechanicCode,
      promotionalPriceCents: value.promotionalPriceCents,
      basePriceCents: value.basePriceCents,
      channel: value.channel,
      productCode: value.productCode,
      storeId: value.storeId,
      sourceId: value.sourceId,
    };
    expect(canonicalOfferIdentity(reversed)).toBe(canonicalOfferIdentity(value));
  });

  it("has an explicit serialization version", () => {
    expect(canonicalOfferIdentity(input())).toMatch(
      /^volantini-watch:offer:v1:/,
    );
  });

  const changedFields: ReadonlyArray<
    readonly [string, Partial<OfferIdentityInput>]
  > = [
    ["source id", { sourceId: "source-b" }],
    ["store id", { storeId: "store-002" }],
    ["product code", { productCode: "product-def" }],
    ["channel", { channel: "online" }],
    ["base price", { basePriceCents: 200 }],
    ["promotional price", { promotionalPriceCents: 150 }],
    ["promotional price becoming absent", { promotionalPriceCents: null }],
    ["mechanic", { mechanicCode: "M008" }],
    ["paid quantity", { paidQuantity: 2 }],
    ["free quantity", { freeQuantity: 1 }],
    ["received quantity", { receivedQuantity: 2 }],
    ["start validity", { validFrom: "2026-12-11" }],
    ["end validity", { validTo: "2026-12-17" }],
  ];

  it.each(changedFields)("changes identity when %s changes", (_label, override) => {
    expect(canonicalOfferIdentity(input(override))).not.toBe(
      canonicalOfferIdentity(input()),
    );
  });

  it("distinguishes null ids from textual null and empty ids", () => {
    const nullStore = canonicalOfferIdentity(input({ storeId: null }));
    expect(nullStore).not.toBe(canonicalOfferIdentity(input({ storeId: "null" })));
    expect(nullStore).not.toBe(canonicalOfferIdentity(input({ storeId: "" })));
  });

  it("escapes delimiters instead of concatenating ambiguous raw fields", () => {
    const first = canonicalOfferIdentity(
      input({ sourceId: 'a","b', storeId: "c" }),
    );
    const second = canonicalOfferIdentity(
      input({ sourceId: "a", storeId: 'b","c' }),
    );
    expect(first).not.toBe(second);
  });

  it("normalizes surrounding whitespace and equivalent Unicode text", () => {
    expect(
      canonicalOfferIdentity(
        input({ sourceId: "  source-a  ", productCode: "code-cafe\u0301" }),
      ),
    ).toBe(canonicalOfferIdentity(input({ productCode: "code-café" })));
  });
});
