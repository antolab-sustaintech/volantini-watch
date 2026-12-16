import { titleVariantOfferKey } from "@volantini-watch/shared";
import type { OfferRecord } from "./repository.js";

export type OfferPersistenceOutcome = "inserted" | "seen";

export interface ExistingOfferVersion {
  id: string;
  offerKey: string;
  rawTitle: string;
}

export interface PlannedOfferInsert {
  record: OfferRecord;
  effectiveOfferKey: string;
  titleBaseOfferKey: string | null;
}

export interface OfferScopeSelection {
  offerKey: string;
  storeId: string;
}

export interface ActiveOfferFamily {
  baseOfferKey: string;
  activeOfferKey: string;
}

export interface OfferBatchPlan {
  outcomes: OfferPersistenceOutcome[];
  inserts: PlannedOfferInsert[];
  seenOfferKeys: string[];
  scopeSelections: OfferScopeSelection[];
  activeFamilies: ActiveOfferFamily[];
}

/**
 * Reproduces the sequential recordOffer decisions in input order, including
 * title variants, duplicate keys, and first-writer alias/fact retention.
 */
export function planOfferBatch(
  records: readonly OfferRecord[],
  existing: readonly ExistingOfferVersion[],
): OfferBatchPlan {
  const known = new Map<string, { rawTitle: string }>();
  const initiallyExistingBaseKeys = new Set<string>();
  for (const offer of existing) {
    known.set(offer.offerKey, { rawTitle: offer.rawTitle });
    initiallyExistingBaseKeys.add(offer.offerKey);
  }

  const outcomes: OfferPersistenceOutcome[] = [];
  const inserts: PlannedOfferInsert[] = [];
  const seenOfferKeys = new Set<string>();
  const scopeSelections: OfferScopeSelection[] = [];
  const latestByBase = new Map<string, string>();
  const occurrencesByBase = new Map<string, number>();

  for (const record of records) {
    const base = known.get(record.offerKey);
    const effectiveOfferKey = base && base.rawTitle !== record.rawTitle
      ? titleVariantOfferKey(record.offerKey, record.rawTitle)
      : record.offerKey;
    const selected = known.get(effectiveOfferKey);

    if (selected) {
      outcomes.push("seen");
      seenOfferKeys.add(effectiveOfferKey);
    } else {
      outcomes.push("inserted");
      const titleBaseOfferKey = effectiveOfferKey === record.offerKey ? null : record.offerKey;
      inserts.push({ record, effectiveOfferKey, titleBaseOfferKey });
      known.set(effectiveOfferKey, { rawTitle: record.rawTitle });
    }

    scopeSelections.push({ offerKey: effectiveOfferKey, storeId: record.storeId });
    latestByBase.set(record.offerKey, effectiveOfferKey);
    occurrencesByBase.set(record.offerKey, (occurrencesByBase.get(record.offerKey) ?? 0) + 1);
  }

  const activeFamilies = [...latestByBase.entries()]
    .filter(([baseOfferKey]) =>
      initiallyExistingBaseKeys.has(baseOfferKey) || (occurrencesByBase.get(baseOfferKey) ?? 0) > 1,
    )
    .map(([baseOfferKey, activeOfferKey]) => ({ baseOfferKey, activeOfferKey }));

  return {
    outcomes,
    inserts,
    seenOfferKeys: [...seenOfferKeys],
    scopeSelections,
    activeFamilies,
  };
}
