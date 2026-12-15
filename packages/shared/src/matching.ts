export type MatchBasis = "exact" | "brand" | "generic";
export type Recurrence = "recurring" | "one_time";
export type TargetBehavior = "hard" | "highlight";
export type WatchChannel = "in_store" | "online" | "both";
export type LocationMode = "default" | "custom" | "anywhere";
export type DiscoveryPolicy = "strict" | "curated" | "open";
export type MatchOutcome = "direct" | "needs_verification" | "alternative";

export type FacetValue = string | number | boolean | null;

export interface UnitPrice {
  /** Euros per unit. The unit is compared explicitly and is never converted here. */
  value: number;
  unit: string;
}

export interface TargetPrice extends UnitPrice {
  behavior: TargetBehavior;
}

export interface StructuredProduct {
  id: string;
  category: string;
  brand: string | null;
  productLine: string | null;
  variant: string | null;
  facets: Readonly<Record<string, FacetValue>>;
  comparisonUnit: string | null;
}

export interface ProductAlias {
  id: string;
  /** Null means that the source description has no confirmed product identity. */
  productId: string | null;
  rawTitle: string;
}

export interface WatchCriteria {
  basis: MatchBasis;
  /** Required for an exact watch. */
  productId: string | null;
  /** Required for brand and generic watches. */
  category: string | null;
  /** Required for a brand watch; unrestricted for a generic watch. */
  brand: string | null;
  /** Every non-null requested facet must be explicitly present on the product. */
  facets: Readonly<Record<string, FacetValue>>;
}

export interface WatchLocation {
  mode: LocationMode;
  /** Used only in custom mode; default mode uses the profile radius. */
  radiusKm: number | null;
}

export interface WatchSettings {
  recurrence: Recurrence;
  target: TargetPrice | null;
  channel: WatchChannel;
  location: WatchLocation;
  discoveryPolicy: DiscoveryPolicy;
}

export interface WatchItem extends WatchCriteria, WatchSettings {
  id: string;
}

export interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface Store {
  id: string;
  coordinates: Coordinates | null;
  active: boolean;
}

export interface MatchingProfile {
  cap: string | null;
  coordinates: Coordinates | null;
  defaultRadiusKm: number | null;
}

export type OnlineOfferScope =
  | { type: "national_delivery" }
  | { type: "cap_delivery"; caps: readonly string[] }
  | { type: "pickup"; storeIds: readonly string[] };

export interface Offer {
  id: string;
  aliasId: string;
  unitPrice: UnitPrice | null;
  channel: "in_store" | "online";
  validFrom: string | null;
  validTo: string | null;
  /** The fully resolved national/regional/local/single-store in-store scope. */
  eligibleStoreIds: readonly string[];
  /** Delivery and pickup options for an online offer. */
  onlineScopes: readonly OnlineOfferScope[];
}

export type PreferenceDecision = "keep" | "reject";
export type PreferenceTargetType = "product" | "brand";

/** A personal buying preference, never an assertion about product identity. */
export interface WatchPreference {
  watchId: string;
  targetType: PreferenceTargetType;
  /** A canonical product id, or a canonical brand name for brand targets. */
  targetId: string;
  decision: PreferenceDecision;
}

export type IdentityDecisionStatus = "confirmed" | "rejected";

/** Per-watch feedback about an exact-alias association, separate from Keep/Reject. */
export interface WatchIdentityDecision {
  watchId: string;
  aliasId: string;
  decision: IdentityDecisionStatus;
}

export interface MatchInput {
  watch: WatchItem;
  products: readonly StructuredProduct[];
  aliases: readonly ProductAlias[];
  /** Offers must already be scoped to account/watch chain exclusions. */
  offers: readonly Offer[];
  stores: readonly Store[];
  profile: MatchingProfile;
  preferences: readonly WatchPreference[];
  identityDecisions: readonly WatchIdentityDecision[];
  /** Inclusive ISO calendar date, YYYY-MM-DD. */
  asOf: string;
}

export interface MatchResult {
  watchId: string;
  offerId: string;
  aliasId: string;
  productId: string | null;
  basis: MatchBasis;
  outcome: MatchOutcome;
  /** Null means no target or no genuinely comparable effective unit price. */
  targetMet: boolean | null;
  /** Kept alternatives are direct in curated mode, but retain this provenance. */
  promotedFromAlternative: boolean;
  /** Denormalized public facts used by presentation and generic aggregation. */
  brand: string | null;
  comparisonUnit: string | null;
  unitPrice: UnitPrice | null;
}

interface TargetEvaluation {
  include: boolean;
  met: boolean | null;
}

interface EvaluatedMatch {
  result: MatchResult;
  alternative: boolean;
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** Accent/case/punctuation-insensitive normalization for candidate generation only. */
export function normalizeMatchText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function normalizedNonEmpty(value: string | null): string | null {
  if (value === null) {
    return null;
  }
  const normalized = normalizeMatchText(value);
  return normalized.length > 0 ? normalized : null;
}

function sameNormalizedText(left: string | null, right: string | null): boolean {
  const normalizedLeft = normalizedNonEmpty(left);
  const normalizedRight = normalizedNonEmpty(right);
  return normalizedLeft !== null && normalizedLeft === normalizedRight;
}

function sameFacetValue(left: FacetValue, right: FacetValue): boolean {
  if (typeof left === "string" || typeof right === "string") {
    return (
      typeof left === "string" &&
      typeof right === "string" &&
      normalizeMatchText(left) === normalizeMatchText(right)
    );
  }
  return left === right;
}

function facetsMatch(
  requested: Readonly<Record<string, FacetValue>>,
  actual: Readonly<Record<string, FacetValue>>,
): boolean {
  return Object.entries(requested).every(([key, expected]) => {
    if (expected === null || !Object.prototype.hasOwnProperty.call(actual, key)) {
      return expected === null;
    }
    const value = actual[key];
    return value !== null && value !== undefined && sameFacetValue(expected, value);
  });
}

function directProduct(
  alias: ProductAlias,
  watch: WatchItem,
  productsById: ReadonlyMap<string, StructuredProduct>,
  rejectedIdentity: boolean,
): StructuredProduct | null {
  if (alias.productId === null) {
    return null;
  }
  const product = productsById.get(alias.productId);
  if (product === undefined) {
    return null;
  }

  switch (watch.basis) {
    case "exact":
      return !rejectedIdentity &&
        watch.productId !== null &&
        alias.productId === watch.productId
        ? product
        : null;
    case "brand":
      return sameNormalizedText(product.category, watch.category) &&
        sameNormalizedText(product.brand, watch.brand) &&
        facetsMatch(watch.facets, product.facets)
        ? product
        : null;
    case "generic":
      return sameNormalizedText(product.category, watch.category) &&
        facetsMatch(watch.facets, product.facets)
        ? product
        : null;
  }
}

function containsPhrase(title: string, phrase: string | null): boolean {
  const normalizedPhrase = normalizedNonEmpty(phrase);
  return (
    normalizedPhrase !== null &&
    ` ${title} `.includes(` ${normalizedPhrase} `)
  );
}

/** Text can generate an identity-review candidate, never a direct exact match. */
function plausibleUnresolvedExact(
  alias: ProductAlias,
  watchedProduct: StructuredProduct | undefined,
): boolean {
  if (watchedProduct === undefined) {
    return false;
  }
  const title = normalizeMatchText(alias.rawTitle);
  return (
    title.length > 0 &&
    containsPhrase(title, watchedProduct.brand) &&
    containsPhrase(title, watchedProduct.productLine) &&
    (watchedProduct.variant === null ||
      containsPhrase(title, watchedProduct.variant))
  );
}

/**
 * Generic and brand discovery may surface an unresolved source description
 * directly when its title contains the requested criteria. It is deliberately
 * limited to watches without structured facet requirements and never grants an
 * exact identity or a canonical product association.
 */
function plausibleUnresolvedDiscovery(
  alias: ProductAlias,
  watch: WatchItem,
): boolean {
  if (
    (watch.basis !== "generic" && watch.basis !== "brand") ||
    watch.category === null ||
    !Object.values(watch.facets).every((value) => value === null)
  ) {
    return false;
  }
  const title = normalizeMatchText(alias.rawTitle);
  if (!containsPhrase(title, watch.category)) return false;
  if (watch.basis === "generic") return watch.brand === null;
  return watch.brand !== null && containsPhrase(title, watch.brand);
}

function validUnitPrice(price: UnitPrice | null): price is UnitPrice {
  return (
    price !== null &&
    Number.isFinite(price.value) &&
    price.value >= 0 &&
    normalizedNonEmpty(price.unit) !== null
  );
}

function evaluateTarget(
  offer: Offer,
  watch: WatchItem,
  comparisonUnit: string | null,
): TargetEvaluation {
  const target = watch.target;
  if (target === null) {
    return { include: true, met: null };
  }

  const targetUnit = normalizedNonEmpty(target.unit);
  const productUnit = normalizedNonEmpty(comparisonUnit);
  const comparable =
    Number.isFinite(target.value) &&
    target.value >= 0 &&
    targetUnit !== null &&
    productUnit === targetUnit &&
    validUnitPrice(offer.unitPrice) &&
    normalizedNonEmpty(offer.unitPrice.unit) === targetUnit;

  if (!comparable || offer.unitPrice === null) {
    return { include: target.behavior === "highlight", met: null };
  }

  const met = offer.unitPrice.value <= target.value;
  return {
    include: target.behavior === "highlight" || met,
    met,
  };
}

function preferenceFor(
  product: StructuredProduct,
  watchId: string,
  preferences: readonly WatchPreference[],
): PreferenceDecision | null {
  let kept = false;
  for (const preference of preferences) {
    if (preference.watchId !== watchId) {
      continue;
    }
    const applies =
      preference.targetType === "product"
        ? preference.targetId === product.id
        : sameNormalizedText(preference.targetId, product.brand);
    if (!applies) {
      continue;
    }
    if (preference.decision === "reject") {
      return "reject";
    }
    kept = true;
  }
  return kept ? "keep" : null;
}

function validIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function isOfferValidOn(offer: Offer, date: string): boolean {
  if (!validIsoDate(date)) {
    return false;
  }
  if (offer.validFrom !== null) {
    if (!validIsoDate(offer.validFrom) || date < offer.validFrom) {
      return false;
    }
  }
  if (offer.validTo !== null) {
    if (!validIsoDate(offer.validTo) || date > offer.validTo) {
      return false;
    }
  }
  return true;
}

function validCoordinates(coordinates: Coordinates | null): coordinates is Coordinates {
  return (
    coordinates !== null &&
    Number.isFinite(coordinates.latitude) &&
    Number.isFinite(coordinates.longitude) &&
    coordinates.latitude >= -90 &&
    coordinates.latitude <= 90 &&
    coordinates.longitude >= -180 &&
    coordinates.longitude <= 180
  );
}

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/** Great-circle distance in kilometres using the mean Earth radius. */
export function haversineDistanceKm(
  left: Coordinates,
  right: Coordinates,
): number {
  const latitudeDelta = toRadians(right.latitude - left.latitude);
  const longitudeDelta = toRadians(right.longitude - left.longitude);
  const leftLatitude = toRadians(left.latitude);
  const rightLatitude = toRadians(right.latitude);
  const a =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(leftLatitude) *
      Math.cos(rightLatitude) *
      Math.sin(longitudeDelta / 2) ** 2;
  return 6_371.0088 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Active stores allowed by default/custom radius, or every active store for anywhere. */
export function getEligibleStoreIds(
  stores: readonly Store[],
  profile: MatchingProfile,
  location: WatchLocation,
): string[] {
  if (location.mode === "anywhere") {
    return stores
      .filter((store) => store.active)
      .map((store) => store.id)
      .sort(compareText);
  }

  const radiusKm =
    location.mode === "custom" ? location.radiusKm : profile.defaultRadiusKm;
  const origin = profile.coordinates;
  if (
    !validCoordinates(origin) ||
    radiusKm === null ||
    !Number.isFinite(radiusKm) ||
    radiusKm < 0
  ) {
    return [];
  }

  return stores
    .filter(
      (store) =>
        store.active &&
        validCoordinates(store.coordinates) &&
        haversineDistanceKm(origin, store.coordinates) <= radiusKm,
    )
    .map((store) => store.id)
    .sort(compareText);
}

/** A sorted unique intersection makes scope results deterministic and rerunnable. */
export function eligibleStoreIntersection(
  offerStoreIds: readonly string[],
  allowedStoreIds: readonly string[],
): string[] {
  const allowed = new Set(allowedStoreIds);
  return [...new Set(offerStoreIds.filter((id) => allowed.has(id)))].sort(
    compareText,
  );
}

function channelAllowed(offer: Offer, channel: WatchChannel): boolean {
  return channel === "both" || offer.channel === channel;
}

export function isOfferInScope(
  offer: Offer,
  watch: WatchItem,
  stores: readonly Store[],
  profile: MatchingProfile,
): boolean {
  if (!channelAllowed(offer, watch.channel)) {
    return false;
  }
  const eligibleStores = getEligibleStoreIds(stores, profile, watch.location);
  if (offer.channel === "in_store") {
    return (
      eligibleStoreIntersection(offer.eligibleStoreIds, eligibleStores).length > 0
    );
  }

  return offer.onlineScopes.some((scope) => {
    switch (scope.type) {
      case "national_delivery":
        return true;
      case "cap_delivery":
        return (
          profile.cap !== null &&
          scope.caps.some((cap) => cap.trim() === profile.cap?.trim())
        );
      case "pickup":
        return (
          eligibleStoreIntersection(scope.storeIds, eligibleStores).length > 0
        );
    }
  });
}

function resultFor(
  watch: WatchItem,
  offer: Offer,
  product: StructuredProduct | null,
  outcome: MatchOutcome,
  targetMet: boolean | null,
  promotedFromAlternative: boolean,
): MatchResult {
  return {
    watchId: watch.id,
    offerId: offer.id,
    aliasId: offer.aliasId,
    productId: product?.id ?? null,
    basis: watch.basis,
    outcome,
    targetMet,
    promotedFromAlternative,
    brand: product?.brand ?? null,
    comparisonUnit: product?.comparisonUnit ?? null,
    unitPrice: offer.unitPrice,
  };
}

function alternativesAllowed(watch: WatchItem): boolean {
  return (
    watch.discoveryPolicy !== "strict" &&
    !(watch.basis === "generic" && watch.discoveryPolicy === "open") &&
    watch.target?.behavior === "hard"
  );
}

function intendedUse(facets: Readonly<Record<string, FacetValue>>): FacetValue {
  return facets.intended_use ?? facets["intended use"] ?? null;
}

function isAlternativeProduct(
  product: StructuredProduct,
  watch: WatchItem,
  watchedProduct: StructuredProduct | undefined,
  targetMet: boolean | null,
): boolean {
  const requiredCategory = watch.category ?? watchedProduct?.category ?? null;
  const requiredUnit =
    watch.basis === "exact"
      ? (watchedProduct?.comparisonUnit ?? null)
      : (watch.target?.unit ?? null);
  const requiredUse = watch.basis === "exact"
    ? intendedUse(watchedProduct?.facets ?? {})
    : intendedUse(watch.facets);
  const candidateUse = intendedUse(product.facets);
  const compatibleUse = typeof requiredUse === "string" &&
    normalizedNonEmpty(requiredUse) !== null &&
    sameNormalizedText(requiredUse, typeof candidateUse === "string" ? candidateUse : null);
  return (
    compatibleUse &&
    targetMet === true &&
    product.comparisonUnit !== null &&
    (watch.basis !== "exact" || product.id !== watch.productId) &&
    sameNormalizedText(product.category, requiredCategory) &&
    sameNormalizedText(product.comparisonUnit, requiredUnit)
  );
}

/** Matches current, channel/location-eligible offers against one active watch. */
export function matchWatchOffers(input: MatchInput): MatchResult[] {
  const productsById = new Map(
    input.products.map((product) => [product.id, product] as const),
  );
  const aliasesById = new Map(
    input.aliases.map((alias) => [alias.id, alias] as const),
  );
  const watchedProduct =
    input.watch.productId === null
      ? undefined
      : productsById.get(input.watch.productId);
  const evaluated: EvaluatedMatch[] = [];

  const orderedOffers = [...input.offers].sort(
    (left, right) =>
      compareText(left.id, right.id) || compareText(left.aliasId, right.aliasId),
  );

  for (const offer of orderedOffers) {
    const alias = aliasesById.get(offer.aliasId);
    if (
      alias === undefined ||
      !isOfferValidOn(offer, input.asOf) ||
      !isOfferInScope(offer, input.watch, input.stores, input.profile)
    ) {
      continue;
    }

    const rejectedIdentity = input.identityDecisions.some(
      (decision) =>
        decision.watchId === input.watch.id &&
        decision.aliasId === alias.id &&
        decision.decision === "rejected",
    );
    const direct = directProduct(
      alias,
      input.watch,
      productsById,
      rejectedIdentity,
    );

    if (direct !== null) {
      const preference = preferenceFor(
        direct,
        input.watch.id,
        input.preferences,
      );
      if (preference === "reject") {
        continue;
      }
      const target = evaluateTarget(offer, input.watch, direct.comparisonUnit);
      if (target.include) {
        evaluated.push({
          result: resultFor(
            input.watch,
            offer,
            direct,
            "direct",
            target.met,
            false,
          ),
          alternative: false,
        });
        continue;
      }
    }

    if (alias.productId === null) {
      if (
        input.watch.basis === "exact" &&
        !rejectedIdentity &&
        plausibleUnresolvedExact(alias, watchedProduct)
      ) {
        const target = evaluateTarget(
          offer,
          input.watch,
          watchedProduct?.comparisonUnit ?? null,
        );
        if (target.include) {
          evaluated.push({
            result: resultFor(
              input.watch,
              offer,
              null,
              "needs_verification",
              target.met,
              false,
            ),
            alternative: false,
          });
        }
      } else if (
        !rejectedIdentity &&
        plausibleUnresolvedDiscovery(alias, input.watch)
      ) {
        const target = evaluateTarget(offer, input.watch, null);
        if (target.include) {
          evaluated.push({
            result: resultFor(
              input.watch,
              offer,
              null,
              "direct",
              target.met,
              false,
            ),
            alternative: false,
          });
        }
      }
      continue;
    }

    const product = productsById.get(alias.productId);
    if (product === undefined || !alternativesAllowed(input.watch)) {
      continue;
    }
    const preference = preferenceFor(product, input.watch.id, input.preferences);
    if (preference === "reject") {
      continue;
    }
    const target = evaluateTarget(offer, input.watch, product.comparisonUnit);
    if (!isAlternativeProduct(product, input.watch, watchedProduct, target.met)) {
      continue;
    }

    const promoted =
      input.watch.discoveryPolicy === "open" ||
      (input.watch.discoveryPolicy === "curated" && preference === "keep");
    evaluated.push({
      result: resultFor(
        input.watch,
        offer,
        product,
        promoted ? "direct" : "alternative",
        target.met,
        promoted,
      ),
      alternative: true,
    });
  }

  const hasDirectMeetingTarget = evaluated.some(
    (candidate) =>
      !candidate.alternative &&
      candidate.result.outcome === "direct" &&
      candidate.result.targetMet === true,
  );

  return evaluated
    .filter(
      (candidate) =>
        !hasDirectMeetingTarget ||
        !candidate.alternative ||
        candidate.result.outcome === "direct",
    )
    .map((candidate) => candidate.result);
}

function usableGroupPrice(result: MatchResult): number | null {
  if (
    result.comparisonUnit === null ||
    !validUnitPrice(result.unitPrice) ||
    normalizedNonEmpty(result.unitPrice.unit) !==
      normalizedNonEmpty(result.comparisonUnit)
  ) {
    return null;
  }
  return result.unitPrice.value;
}

function betterGenericOffer(left: MatchResult, right: MatchResult): MatchResult {
  const leftPrice = usableGroupPrice(left);
  const rightPrice = usableGroupPrice(right);
  if (leftPrice === null && rightPrice !== null) {
    return right;
  }
  if (leftPrice !== null && rightPrice === null) {
    return left;
  }
  if (leftPrice !== null && rightPrice !== null && leftPrice !== rightPrice) {
    return leftPrice < rightPrice ? left : right;
  }
  return compareText(left.offerId, right.offerId) <= 0 ? left : right;
}

/**
 * Keeps one direct generic representative per brand and genuine comparison unit.
 * Unknown brands/units and non-direct outcomes are retained without being grouped.
 */
export function aggregateGenericMatches(
  matches: readonly MatchResult[],
): MatchResult[] {
  const representatives = new Map<string, MatchResult>();
  const ungrouped: MatchResult[] = [];

  for (const match of matches) {
    const brand = normalizedNonEmpty(match.brand);
    const unit = normalizedNonEmpty(match.comparisonUnit);
    if (
      match.basis !== "generic" ||
      match.outcome !== "direct" ||
      match.promotedFromAlternative ||
      brand === null ||
      unit === null
    ) {
      ungrouped.push(match);
      continue;
    }
    const key = JSON.stringify([brand, unit]);
    const existing = representatives.get(key);
    representatives.set(
      key,
      existing === undefined ? match : betterGenericOffer(existing, match),
    );
  }

  return [...representatives.values(), ...ungrouped].sort(
    (left, right) =>
      compareText(left.offerId, right.offerId) ||
      compareText(left.aliasId, right.aliasId),
  );
}
