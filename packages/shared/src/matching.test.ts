import { describe, expect, it } from "vitest";
import {
  aggregateGenericMatches,
  eligibleStoreIntersection,
  getEligibleStoreIds,
  haversineDistanceKm,
  isOfferInScope,
  isOfferValidOn,
  matchWatchOffers,
  normalizeMatchText,
} from "./matching.js";
import type {
  MatchInput,
  MatchResult,
  Offer,
  ProductAlias,
  Store,
  StructuredProduct,
  WatchItem,
} from "./matching.js";

const wantedProduct: StructuredProduct = {
  id: "product-wanted",
  category: "pasta",
  brand: "Marca A",
  productLine: "Fusilli",
  variant: "classico",
  facets: { shape: "fusilli", wholemeal: false, intended_use: "pasta" },
  comparisonUnit: "eur_per_kg",
};

const otherVariant: StructuredProduct = {
  ...wantedProduct,
  id: "product-other-variant",
  variant: "integrale",
  facets: { shape: "fusilli", wholemeal: true, intended_use: "pasta" },
};

const alternativeProduct: StructuredProduct = {
  ...wantedProduct,
  id: "product-alternative",
  brand: "Marca B",
  productLine: "Penne",
  variant: "classico",
  facets: { shape: "penne", wholemeal: false, intended_use: "pasta" },
};

const nearStore: Store = {
  id: "store-near",
  coordinates: { latitude: 41.9, longitude: 12.5 },
  active: true,
};
const farStore: Store = {
  id: "store-far",
  coordinates: { latitude: 45.464, longitude: 9.19 },
  active: true,
};
const inactiveStore: Store = {
  id: "store-inactive",
  coordinates: { latitude: 41.9, longitude: 12.5 },
  active: false,
};

function watch(overrides: Partial<WatchItem> = {}): WatchItem {
  return {
    id: "watch-1",
    basis: "exact",
    productId: wantedProduct.id,
    category: null,
    brand: null,
    facets: {},
    recurrence: "recurring",
    target: null,
    channel: "in_store",
    location: { mode: "default", radiusKm: null },
    discoveryPolicy: "strict",
    ...overrides,
  };
}

function offer(overrides: Partial<Offer> = {}): Offer {
  return {
    id: "offer-1",
    aliasId: "alias-1",
    unitPrice: { value: 1.5, unit: "eur_per_kg" },
    channel: "in_store",
    validFrom: "2026-12-08",
    validTo: "2026-12-16",
    eligibleStoreIds: [nearStore.id],
    onlineScopes: [],
    ...overrides,
  };
}

function input(overrides: Partial<MatchInput> = {}): MatchInput {
  return {
    watch: watch(),
    products: [wantedProduct, otherVariant, alternativeProduct],
    aliases: [
      {
        id: "alias-1",
        productId: wantedProduct.id,
        rawTitle: "Marca A Fusilli classico 500 g",
      },
    ],
    offers: [offer()],
    stores: [nearStore, farStore, inactiveStore],
    profile: {
      cap: "00100",
      coordinates: { latitude: 41.9, longitude: 12.5 },
      defaultRadiusKm: 20,
    },
    preferences: [],
    identityDecisions: [],
    asOf: "2026-12-10",
    ...overrides,
  };
}

function genericWatch(overrides: Partial<WatchItem> = {}): WatchItem {
  return watch({
    basis: "generic",
    productId: null,
    category: "pasta",
    brand: null,
    facets: {},
    discoveryPolicy: "open",
    ...overrides,
  });
}

describe("exact identity and structured direct matching", () => {
  it("turns fuzzy unresolved text into needs_verification, never direct", () => {
    const result = matchWatchOffers(
      input({
        aliases: [
          {
            id: "alias-1",
            productId: null,
            rawTitle: "  MÀRCA   A fusilli CLASSICO, 500 g ",
          },
        ],
      }),
    );

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      outcome: "needs_verification",
      productId: null,
      targetMet: null,
    });
  });

  it("allows direct exact only after the alias resolves to the watched product", () => {
    const unresolved = matchWatchOffers(
      input({
        aliases: [{ id: "alias-1", productId: null, rawTitle: "unrelated" }],
      }),
    );
    const resolved = matchWatchOffers(input());

    expect(unresolved).toEqual([]);
    expect(resolved[0]).toMatchObject({
      outcome: "direct",
      productId: wantedProduct.id,
    });
  });

  it("does not create a false exact match for a different meaningful variant", () => {
    const result = matchWatchOffers(
      input({
        aliases: [
          {
            id: "alias-1",
            productId: otherVariant.id,
            rawTitle: "Marca A Fusilli classico 500 g",
          },
        ],
      }),
    );
    expect(result).toEqual([]);

    const unresolvedWrongVariant = matchWatchOffers(
      input({
        aliases: [
          {
            id: "alias-1",
            productId: null,
            rawTitle: "Marca A Fusilli integrale 500 g",
          },
        ],
      }),
    );
    expect(unresolvedWrongVariant).toEqual([]);
  });

  it("honors an identity rejection without confusing it with a buying preference", () => {
    const result = matchWatchOffers(
      input({
        aliases: [
          {
            id: "alias-1",
            productId: null,
            rawTitle: "Marca A Fusilli classico 500 g",
          },
        ],
        identityDecisions: [
          { watchId: "watch-1", aliasId: "alias-1", decision: "rejected" },
        ],
      }),
    );
    expect(result).toEqual([]);
  });

  it("matches brand watches only on structured category, brand, and facets", () => {
    const brandWatch = watch({
      basis: "brand",
      productId: null,
      category: "Pásta",
      brand: "márca a",
      facets: { shape: "FUSILLI", wholemeal: false },
    });
    expect(matchWatchOffers(input({ watch: brandWatch }))[0]).toMatchObject({
      basis: "brand",
      outcome: "direct",
    });

    expect(
      matchWatchOffers(
        input({ watch: brandWatch, aliases: unresolvedAlias() }),
      ),
    ).toEqual([]);
    expect(
      matchWatchOffers(
        input({
          watch: { ...brandWatch, facets: { shape: "fusilli", organic: true } },
        }),
      ),
    ).toEqual([]);
    expect(
      matchWatchOffers(
        input({ watch: { ...brandWatch, brand: "Marca B" } }),
      ),
    ).toEqual([]);
  });

  it("matches generic watches across brands without relying on alias text", () => {
    const result = matchWatchOffers(
      input({
        watch: genericWatch(),
        aliases: [
          {
            id: "alias-1",
            productId: alternativeProduct.id,
            rawTitle: "descrizione non strutturata",
          },
        ],
      }),
    );
    expect(result[0]).toMatchObject({
      basis: "generic",
      outcome: "direct",
      productId: alternativeProduct.id,
    });
  });

  it("returns unresolved brand offers directly by normalized category and brand phrases", () => {
    const brandWatch = watch({
      basis: "brand",
      productId: null,
      category: "Dentifricio",
      brand: "Elmex",
      facets: {},
      discoveryPolicy: "curated",
    });
    const matched = matchWatchOffers(
      input({
        watch: brandWatch,
        aliases: [{
          id: "alias-1",
          productId: null,
          rawTitle: "ELMEX dentifricio Ripara Smalto 75 ml",
        }],
      }),
    );
    expect(matched).toHaveLength(1);
    expect(matched[0]).toMatchObject({
      basis: "brand",
      outcome: "direct",
      productId: null,
      comparisonUnit: null,
    });

    expect(matchWatchOffers(input({
      watch: brandWatch,
      aliases: [{
        id: "alias-1",
        productId: null,
        rawTitle: "Colgate dentifricio Maximum Caries Protection 100 ml",
      }],
    }))).toEqual([]);

    expect(matchWatchOffers(input({
      watch: { ...brandWatch, facets: { whitening: true } },
      aliases: [{
        id: "alias-1",
        productId: null,
        rawTitle: "ELMEX dentifricio Ripara Smalto 75 ml",
      }],
    }))).toEqual([]);
  });

  it("returns unresolved generic offers directly by normalized category phrase", () => {
    const chipsWatch = genericWatch({
      category: "Patatine",
      facets: {},
      discoveryPolicy: "open",
    });
    const mismatched = matchWatchOffers(
      input({
        watch: chipsWatch,
        aliases: [{
          id: "alias-1",
          productId: null,
          rawTitle: "PATATINE classiche 500 g",
        }],
        offers: [offer({ unitPrice: { value: 4, unit: "eur_per_kg" } })],
      }),
    );
    expect(mismatched).toHaveLength(1);
    expect(mismatched[0]).toMatchObject({
      basis: "generic",
      outcome: "direct",
      productId: null,
      comparisonUnit: null,
    });

    expect(matchWatchOffers(input({
      watch: chipsWatch,
      aliases: [{
        id: "alias-1",
        productId: null,
        rawTitle: "Patate surgelate 1 kg",
      }],
    }))).toEqual([]);

    expect(matchWatchOffers(input({
      watch: genericWatch({
        category: "Patatine",
        facets: { wholemeal: false },
      }),
      aliases: [{
        id: "alias-1",
        productId: null,
        rawTitle: "Patatine classiche 500 g",
      }],
    }))).toEqual([]);
  });
});

describe("preferences, discovery, and alternatives", () => {
  const hardTarget = { value: 1, unit: "eur_per_kg", behavior: "hard" } as const;
  const cheapAlternativeOffer = offer({
    id: "offer-alternative",
    aliasId: "alias-alternative",
    unitPrice: { value: 0.9, unit: "eur_per_kg" },
  });
  const alternativeAlias: ProductAlias = {
    id: "alias-alternative",
    productId: alternativeProduct.id,
    rawTitle: "Marca B Penne 500 g",
  };

  it("hides rejected direct products and scopes decisions to their watch", () => {
    const rejected = matchWatchOffers(
      input({
        preferences: [
          {
            watchId: "watch-1",
            targetType: "product",
            targetId: wantedProduct.id,
            decision: "reject",
          },
        ],
      }),
    );
    const anotherWatch = matchWatchOffers(
      input({
        preferences: [
          {
            watchId: "watch-other",
            targetType: "product",
            targetId: wantedProduct.id,
            decision: "reject",
          },
        ],
      }),
    );
    expect(rejected).toEqual([]);
    expect(anotherWatch).toHaveLength(1);
  });

  it("does not introduce alternatives for strict watches", () => {
    const result = matchWatchOffers(
      input({
        watch: watch({ target: hardTarget, discoveryPolicy: "strict" }),
        aliases: [alternativeAlias],
        offers: [cheapAlternativeOffer],
      }),
    );
    expect(result).toEqual([]);
  });

  it("curates undecided alternatives and promotes kept alternatives", () => {
    const base = input({
      watch: watch({ target: hardTarget, discoveryPolicy: "curated" }),
      aliases: [alternativeAlias],
      offers: [cheapAlternativeOffer],
    });
    expect(matchWatchOffers(base)[0]).toMatchObject({
      outcome: "alternative",
      promotedFromAlternative: false,
    });

    const kept = matchWatchOffers({
      ...base,
      preferences: [
        {
          watchId: "watch-1",
          targetType: "brand",
          targetId: "marca b",
          decision: "keep",
        },
      ],
    });
    expect(kept[0]).toMatchObject({
      outcome: "direct",
      promotedFromAlternative: true,
    });

    const rejected = matchWatchOffers({
      ...base,
      preferences: [
        {
          watchId: "watch-1",
          targetType: "brand",
          targetId: "Marca B",
          decision: "reject",
        },
      ],
    });
    expect(rejected).toEqual([]);
  });

  it("promotes undecided alternatives directly for open watches without requiring Keep", () => {
    const result = matchWatchOffers(
      input({
        watch: watch({ target: hardTarget, discoveryPolicy: "open" }),
        aliases: [alternativeAlias],
        offers: [cheapAlternativeOffer],
      }),
    );
    expect(result[0]).toMatchObject({
      outcome: "direct",
      promotedFromAlternative: true,
    });
  });

  it("does not add a generic alternatives section to generic-open watches", () => {
    const result = matchWatchOffers(
      input({
        watch: genericWatch({
          facets: { shape: "fusilli" },
          target: hardTarget,
          discoveryPolicy: "open",
        }),
        aliases: [alternativeAlias],
        offers: [cheapAlternativeOffer],
      }),
    );
    expect(result).toEqual([]);
  });

  it("requires a hard target, category, and comparison unit for alternatives", () => {
    const base = input({
      watch: watch({ target: hardTarget, discoveryPolicy: "curated" }),
      aliases: [alternativeAlias],
      offers: [cheapAlternativeOffer],
    });
    expect(matchWatchOffers(base)[0]?.outcome).toBe("alternative");
    expect(
      matchWatchOffers({
        ...base,
        watch: watch({
          target: { ...hardTarget, behavior: "highlight" },
          discoveryPolicy: "curated",
        }),
      }),
    ).toEqual([]);
    expect(
      matchWatchOffers({
        ...base,
        products: [
          wantedProduct,
          { ...alternativeProduct, category: "riso" },
        ],
      }),
    ).toEqual([]);
    expect(
      matchWatchOffers({
        ...base,
        products: [
          wantedProduct,
          { ...alternativeProduct, comparisonUnit: "eur_per_l" },
        ],
      }),
    ).toEqual([]);
    expect(
      matchWatchOffers({
        ...base,
        products: [
          wantedProduct,
          { ...alternativeProduct, facets: { ...alternativeProduct.facets, intended_use: null } },
        ],
      }),
    ).toEqual([]);
    expect(
      matchWatchOffers({
        ...base,
        products: [
          wantedProduct,
          { ...alternativeProduct, facets: { ...alternativeProduct.facets, intended_use: "another use" } },
        ],
      }),
    ).toEqual([]);
  });

  it("suppresses undecided alternatives when a direct offer meets the hard target", () => {
    const result = matchWatchOffers(
      input({
        watch: watch({ target: hardTarget, discoveryPolicy: "curated" }),
        aliases: [
          {
            id: "alias-1",
            productId: wantedProduct.id,
            rawTitle: "Marca A Fusilli classico",
          },
          alternativeAlias,
        ],
        offers: [
          offer({ unitPrice: { value: 0.8, unit: "eur_per_kg" } }),
          cheapAlternativeOffer,
        ],
      }),
    );
    expect(result.map((match) => match.offerId)).toEqual(["offer-1"]);
  });
});

describe("target behavior", () => {
  it("hard filters prices above the target and unknown/incomparable prices", () => {
    const hardWatch = genericWatch({
      target: { value: 1, unit: "eur_per_kg", behavior: "hard" },
    });
    expect(
      matchWatchOffers(
        input({
          watch: hardWatch,
          offers: [offer({ unitPrice: { value: 1.01, unit: "eur_per_kg" } })],
        }),
      ),
    ).toEqual([]);
    expect(
      matchWatchOffers(
        input({ watch: hardWatch, offers: [offer({ unitPrice: null })] }),
      ),
    ).toEqual([]);
    expect(
      matchWatchOffers(
        input({
          watch: hardWatch,
          offers: [offer({ unitPrice: { value: 0.5, unit: "eur_per_l" } })],
        }),
      ),
    ).toEqual([]);

    const atTarget = matchWatchOffers(
      input({
        watch: hardWatch,
        offers: [offer({ unitPrice: { value: 1, unit: "eur_per_kg" } })],
      }),
    );
    expect(atTarget[0]?.targetMet).toBe(true);
  });

  it("highlight includes all direct offers and marks only comparable target state", () => {
    const highlightWatch = genericWatch({
      target: { value: 1, unit: "eur_per_kg", behavior: "highlight" },
    });
    const result = matchWatchOffers(
      input({
        watch: highlightWatch,
        aliases: [
          { id: "alias-above", productId: wantedProduct.id, rawTitle: "a" },
          { id: "alias-unknown", productId: wantedProduct.id, rawTitle: "b" },
          { id: "alias-unit", productId: wantedProduct.id, rawTitle: "c" },
        ],
        offers: [
          offer({
            id: "offer-above",
            aliasId: "alias-above",
            unitPrice: { value: 2, unit: "eur_per_kg" },
          }),
          offer({
            id: "offer-unknown",
            aliasId: "alias-unknown",
            unitPrice: null,
          }),
          offer({
            id: "offer-unit",
            aliasId: "alias-unit",
            unitPrice: { value: 0.5, unit: "eur_per_l" },
          }),
        ],
      }),
    );
    expect(result.map((match) => [match.offerId, match.targetMet])).toEqual([
      ["offer-above", false],
      ["offer-unit", null],
      ["offer-unknown", null],
    ]);
  });
});

describe("geographic, channel, and validity scope", () => {
  it("computes Haversine distance and intersects eligible stores deterministically", () => {
    expect(
      haversineDistanceKm(
        { latitude: 0, longitude: 0 },
        { latitude: 0, longitude: 1 },
      ),
    ).toBeCloseTo(111.195, 2);
    expect(
      eligibleStoreIntersection(
        ["store-far", "store-near", "store-near", "store-other"],
        ["store-near", "store-far"],
      ),
    ).toEqual(["store-far", "store-near"]);
  });

  it("applies default/custom radii and anywhere to active stores", () => {
    const base = input();
    expect(
      getEligibleStoreIds(base.stores, base.profile, {
        mode: "default",
        radiusKm: null,
      }),
    ).toEqual([nearStore.id]);
    expect(
      getEligibleStoreIds(base.stores, base.profile, {
        mode: "custom",
        radiusKm: 600,
      }),
    ).toEqual([farStore.id, nearStore.id]);
    expect(
      getEligibleStoreIds(base.stores, base.profile, {
        mode: "anywhere",
        radiusKm: null,
      }),
    ).toEqual([farStore.id, nearStore.id]);
    expect(
      getEligibleStoreIds(
        base.stores,
        { ...base.profile, coordinates: null },
        { mode: "default", radiusKm: null },
      ),
    ).toEqual([]);
  });

  it("requires an in-store offer to intersect the watch's eligible stores", () => {
    const farOnly = offer({ eligibleStoreIds: [farStore.id] });
    expect(
      isOfferInScope(farOnly, watch(), input().stores, input().profile),
    ).toBe(false);
    expect(
      isOfferInScope(
        farOnly,
        watch({ location: { mode: "anywhere", radiusKm: null } }),
        input().stores,
        input().profile,
      ),
    ).toBe(true);
    expect(matchWatchOffers(input({ offers: [farOnly] }))).toEqual([]);
  });

  it("keeps online national, CAP delivery, and pickup scope separate", () => {
    const national = offer({
      channel: "online",
      eligibleStoreIds: [],
      onlineScopes: [{ type: "national_delivery" }],
    });
    const capDelivery = offer({
      channel: "online",
      eligibleStoreIds: [],
      onlineScopes: [{ type: "cap_delivery", caps: ["20100"] }],
    });
    const pickup = offer({
      channel: "online",
      eligibleStoreIds: [],
      onlineScopes: [{ type: "pickup", storeIds: [farStore.id] }],
    });
    const onlineWatch = watch({ channel: "online" });
    const base = input();

    expect(isOfferInScope(national, onlineWatch, base.stores, base.profile)).toBe(
      true,
    );
    expect(
      isOfferInScope(capDelivery, onlineWatch, base.stores, base.profile),
    ).toBe(false);
    expect(
      isOfferInScope(
        offer({
          ...capDelivery,
          onlineScopes: [{ type: "cap_delivery", caps: ["00100"] }],
        }),
        onlineWatch,
        base.stores,
        base.profile,
      ),
    ).toBe(true);
    expect(isOfferInScope(pickup, onlineWatch, base.stores, base.profile)).toBe(
      false,
    );
    expect(
      isOfferInScope(
        pickup,
        {
          ...onlineWatch,
          location: { mode: "anywhere", radiusKm: null },
        },
        base.stores,
        base.profile,
      ),
    ).toBe(true);
    expect(isOfferInScope(national, watch(), base.stores, base.profile)).toBe(
      false,
    );
    expect(
      isOfferInScope(
        national,
        watch({ channel: "in_store" }),
        base.stores,
        base.profile,
      ),
    ).toBe(false);
  });

  it("uses inclusive validity boundaries and excludes expired offers", () => {
    const current = offer({ validFrom: "2026-12-10", validTo: "2026-12-10" });
    expect(isOfferValidOn(current, "2026-12-10")).toBe(true);
    expect(isOfferValidOn(current, "2026-12-11")).toBe(false);
    expect(matchWatchOffers(input({ offers: [current], asOf: "2026-12-11" }))).toEqual(
      [],
    );
  });
});

describe("generic aggregation", () => {
  it("selects the best offer per brand and comparison unit without mixing units", () => {
    const brandASecond: StructuredProduct = {
      ...wantedProduct,
      id: "product-a-2",
      productLine: "Spaghetti",
    };
    const litreProduct: StructuredProduct = {
      ...alternativeProduct,
      id: "product-litre",
      comparisonUnit: "eur_per_l",
    };
    const products = [wantedProduct, brandASecond, alternativeProduct, litreProduct];
    const aliases = products.map((product, index): ProductAlias => {
      const alias: ProductAlias = {
        id: `alias-${index}`,
        productId: product.id,
        rawTitle: product.id,
      };
      return alias;
    });
    const prices = [1.2, 0.8, 1.1, 0.7];
    const offers = products.map((product, index) =>
      offer({
        id: `offer-${index}`,
        aliasId: `alias-${index}`,
        unitPrice: {
          value: prices[index] ?? 0,
          unit: product.comparisonUnit ?? "unknown",
        },
      }),
    );
    const matches = matchWatchOffers(
      input({ watch: genericWatch(), products, aliases, offers }),
    );
    const aggregated = aggregateGenericMatches(matches);

    expect(aggregated.map((match) => match.offerId)).toEqual([
      "offer-1",
      "offer-2",
      "offer-3",
    ]);
    expect(aggregated.map((match) => match.unitPrice?.value)).toEqual([
      0.8,
      1.1,
      0.7,
    ]);
  });

  it("does not collapse unknown units or non-direct outcomes into comparable groups", () => {
    const direct: MatchResult = {
      watchId: "watch-1",
      offerId: "offer-direct",
      aliasId: "alias-direct",
      productId: "product-direct",
      basis: "generic",
      outcome: "direct",
      targetMet: null,
      promotedFromAlternative: false,
      brand: null,
      comparisonUnit: null,
      unitPrice: null,
    };
    const verification: MatchResult = {
      ...direct,
      offerId: "offer-verification",
      aliasId: "alias-verification",
      productId: null,
      basis: "exact",
      outcome: "needs_verification",
      brand: "Marca A",
      comparisonUnit: "eur_per_kg",
    };
    expect(aggregateGenericMatches([direct, verification])).toEqual([
      direct,
      verification,
    ]);
  });
});

function unresolvedAlias(): ProductAlias[] {
  return [
    {
      id: "alias-1",
      productId: null,
      rawTitle: "Marca A Fusilli classico 500 g",
    },
  ];
}

describe("text normalization", () => {
  it("normalizes accents, case, punctuation, and whitespace for candidates", () => {
    expect(normalizeMatchText("  Màrca-A,  FUSILLI ")).toBe("marca a fusilli");
  });
});
