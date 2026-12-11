/**
 * Public data sources whose facts are stored in the database and shown to users.
 *
 * Keep this list factual: one entry per source that actually contributes data.
 * The UI renders it directly, so it must stay importable from the shared package
 * and free of network access, environment variables, or user data.
 */
export type Attribution = {
  /** Stable slug, also usable as a React key. */
  readonly id: string;
  /** Source or dataset name as published by the provider. */
  readonly name: string;
  /** Public landing page of the source. */
  readonly url: string;
  /** Human-readable license name. */
  readonly license: string;
  /** License deed. */
  readonly licenseUrl: string;
  /** What this project takes from the source, in Italian UI language. */
  readonly usedFor: string;
};

export const attributions: readonly Attribution[] = [
  {
    id: "geonames-postal-codes",
    name: "GeoNames",
    url: "https://www.geonames.org/",
    license: "CC BY 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
    usedFor:
      "Centroidi dei CAP italiani (cap,lat,lon) usati per calcolare il raggio delle ricerche.",
  },
];
