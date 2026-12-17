import type { SourceBootstrap } from "../config.js";
import type { OfferRecord } from "../db/repository.js";
import type {
  SourcePublicationSnapshot,
  StoredPublicationContent,
} from "../publication-content.js";
import type { ScanLocation } from "../store-selection.js";

export interface SourceStore {
  externalId: string;
  name: string;
  description: string | null;
  city: string | null;
  province: string | null;
  cap: string | null;
  lat: number;
  lon: number;
  isClosed: boolean;
}

export interface SourcePublication {
  externalId: string;
  slug: string | null;
  title: string;
  sourceUrl: string;
  validFrom: string | null;
  validTo: string | null;
}

export interface PublicationContext {
  sourceId: string;
  store: SourceStore;
  storeId: string;
  publication: SourcePublication;
  publicationId: string;
}

export interface CollectPublicationInput {
  context: PublicationContext;
  existing: StoredPublicationContent | null;
  maxPages: number;
}

interface PublicationCollectionTiming {
  sourceFetchMs: number;
  offerMappingMs: number;
}

export type PublicationCollection =
  | ({
      unchanged: true;
      content: StoredPublicationContent;
    } & PublicationCollectionTiming)
  | ({
      unchanged: false;
      parserVersion: string;
      snapshot: SourcePublicationSnapshot;
    } & PublicationCollectionTiming);

export interface SourceAdapter {
  readonly sourceId: string;
  readonly requiredPaths: readonly string[];
  assertPublicPathAllowed(path: string | URL): Promise<void>;
  listStores(): Promise<SourceStore[]>;
  selectStores(
    stores: readonly SourceStore[],
    locations: readonly ScanLocation[],
  ): SourceStore[];
  /** Optional diagnostics for explicitly configured store filters. */
  selectionErrors?(
    stores: readonly SourceStore[],
    locations: readonly ScanLocation[],
  ): string[];
  listPublications(store: SourceStore): Promise<SourcePublication[]>;
  /** Optional diagnostics for explicitly configured publication filters. */
  publicationSelectionErrors?(
    store: SourceStore,
    publications: readonly SourcePublication[],
  ): string[];
  collectPublication(input: CollectPublicationInput): Promise<PublicationCollection>;
}

export interface SourceRobotsProbe {
  assertPublicPathAllowed(path: string | URL): Promise<void>;
}

export interface SourceFixtureResult {
  stores: number;
  publications: number;
  offers: OfferRecord[];
  rejected: number;
  ignored: number;
}

export interface SourceDefinition<TSettings = unknown> {
  readonly sourceId: string;
  readonly envPrefix: string;
  readonly requiredPaths: readonly string[];
  parseSettings(
    env: NodeJS.ProcessEnv,
    bootstrap: SourceBootstrap | null,
    options?: { allowEnvBaseUrl?: boolean },
  ): TSettings;
  createAdapter(settings: TSettings): SourceAdapter;
  createRobotsProbe(baseUrl: string): SourceRobotsProbe;
  runFixture?: () => Promise<SourceFixtureResult>;
}
