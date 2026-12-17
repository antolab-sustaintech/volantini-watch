import { haversineDistanceKm } from "@volantini-watch/shared";

export interface ScanStore {
  readonly externalId: string;
  readonly lat: number;
  readonly lon: number;
  readonly isClosed: boolean;
}

export interface ScanLocation {
  /** Null when the profile CAP has no imported centroid. */
  readonly coordinates: { readonly latitude: number; readonly longitude: number } | null;
  readonly radiusKm: number | null;
  readonly anywhere: boolean;
}

/**
 * Stores worth scanning for the owner's active watches.
 *
 * Selection is derived from geography rather than a hand-maintained store list:
 * closed stores are dropped, `anywhere` watches admit every open store, and
 * default/custom watches admit stores inside their radius. Unknown coordinates
 * never match, so a missing CAP fails visibly instead of scanning the country.
 * Adapters may still apply an explicit per-source override before this helper.
 */
export function selectStoresToScan(
  stores: readonly ScanStore[],
  locations: readonly ScanLocation[],
): ScanStore[] {
  const open = stores.filter((store) => !store.isClosed);
  const anywhere = locations.some((location) => location.anywhere);
  const selected = anywhere
    ? open
    : open.filter((store) =>
        locations.some((location) => {
          if (!location.coordinates || location.radiusKm === null) return false;
          if (!Number.isFinite(location.radiusKm) || location.radiusKm < 0) return false;
          return (
            haversineDistanceKm(location.coordinates, {
              latitude: store.lat,
              longitude: store.lon,
            }) <= location.radiusKm
          );
        }),
      );
  const seen = new Set<string>();
  return selected
    .filter((store) => {
      if (seen.has(store.externalId)) return false;
      seen.add(store.externalId);
      return true;
    })
    .sort((left, right) => left.externalId.localeCompare(right.externalId));
}
