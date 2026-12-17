import { createHash } from "node:crypto";
import type { OfferRecord } from "./db/repository.js";

export interface StoredContentPage {
  contentHash: string;
  etag: string | null;
  lastModified: string | null;
}

export interface StoredPublicationContent {
  publicationId: string;
  parserVersion: string;
  contentHash: string;
  /** Number of source offer candidates/items declared or discovered. */
  sourceItemCount: number;
  acceptedCount: number;
  rejectedCount: number;
  ignoredCount: number;
  pageCount: number;
  pages: StoredContentPage[];
  verifiedAt: Date;
}

/** Source-neutral snapshot produced by any adapter for one changed publication. */
export interface SourcePublicationSnapshot {
  sourceItemCount: number;
  acceptedCount: number;
  rejectedCount: number;
  ignoredCount: number;
  pageCount: number;
  contentHash: string;
  pages: StoredContentPage[];
  offers: OfferRecord[];
  errors: string[];
}

export function combinedContentHash(
  parserVersion: string,
  pageHashes: readonly string[],
): string {
  const hash = createHash("sha256");
  hash.update(parserVersion);
  for (const pageHash of pageHashes) {
    hash.update("\0");
    hash.update(pageHash);
  }
  return hash.digest("hex");
}

export function storedContentFromSnapshot(
  publicationId: string,
  snapshot: Pick<
    SourcePublicationSnapshot,
    | "sourceItemCount"
    | "acceptedCount"
    | "rejectedCount"
    | "ignoredCount"
    | "pageCount"
    | "contentHash"
    | "pages"
  >,
  parserVersion: string,
): Omit<StoredPublicationContent, "verifiedAt"> {
  return {
    publicationId,
    parserVersion,
    contentHash: snapshot.contentHash,
    sourceItemCount: snapshot.sourceItemCount,
    acceptedCount: snapshot.acceptedCount,
    rejectedCount: snapshot.rejectedCount,
    ignoredCount: snapshot.ignoredCount,
    pageCount: snapshot.pageCount,
    pages: snapshot.pages,
  };
}
