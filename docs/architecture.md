# Architecture

## Status and boundaries

M0 validated the domain concepts in `docs/domain.md`. The M1 foundation migration is `db/migrations/0001_foundation.sql`; it contains public source facts only. The structured `structured-json` adapter, live selected-store validation, offline dry-run, and two-run persistence/idempotency checks are complete.

M2 adds `db/migrations/0002_owner_matching.sql` with canonical products/aliases, private owner/watch data, match/alert state, and grouped digest deliveries. The additive migration backfills aliases without rewriting M1 offer history. The owner-only bot, deterministic matcher, and outbox are implemented; real Telegram week-long validation remains pending.

First-party collection rules and current source status are in `docs/sources.md`.

## Components

```text
Telegram user ── Bot chat + Mini App
                     │
                     ▼
             apps/web (Next.js on Vercel)
             webhook + API + Mini App UI
                     │
                     ▼
                PostgreSQL
                     ▲
GitHub Actions ── apps/scanner
                  stores/publications → extract → normalize
                  → resolve products/scopes → match → digest
```

- `apps/web`: Telegram webhook, authenticated Mini App APIs, watch/catalog UI.
- `apps/scanner`: standalone scheduled Node process with source checkpoints and per-source failure isolation. One central run serves every user: it fetches each selected store's publications once, persists shared commercial facts, and then matches them per user. Users never trigger source requests, and private data (CAP, watches) only influences which public stores are fetched — the union of all active watches' coverage.
- `packages/shared`: schemas, normalization, product/offer types, promotion calculations, deterministic matching/scope logic, Telegram primitives, digest rendering, and Italian strings.
- `packages/db`: server-only owner, matching, and delivery repositories. Every private helper requires an internal user id after Telegram identity resolution.
- PostgreSQL: server-only access. No direct browser access.

## Core data concepts

These are domain entities, not a final SQL schema:

- **Product / ProductAlias:** canonical structured identity and source descriptions.
- **Store:** stable chain store id, region, coordinates, and activity status.
- **Publication:** stable flyer/promotion-page identity from one source.
- **PublicationContent:** fetched content identity and extraction version/status; media itself is not retained.
- **Offer:** extracted commercial facts, price mechanics, conditions, validity, source page/link, first/last observation.
- **OfferScope:** eligible stores or online delivery/pickup availability.
- **SourceCheck:** scan/extraction completeness and failures for reliable history.
- **WatchItem:** product criteria plus recurrence, target, channel, location, chain, and discovery policies.
- **WatchDecision:** per-watch brand/product preferences and identity decisions.
- **Match:** direct, needs-verification, or alternative, with evidence/status.
- **Digest / Delivery:** grouped notification state and idempotent ordinary reruns.

Product identity and offer identity are separate. Reclassifying a product must not rewrite the raw extracted offer facts.

## Identity and versioning

Three identities must not be conflated:

1. **Publication identity:** stable source + external publication key.
2. **Content identity:** canonical hash of fetched content.
3. **Extraction identity:** content hash + parser/prompt/schema/extractor version.

An unchanged extraction identity is skipped. A parser or prompt improvement can trigger reprocessing without requiring the source bytes to change.

Offer identity includes source description, channel, geographic/store scope, price mechanics, conditions, and validity. Repeated scans update observation metadata rather than duplicating facts. If the source title changes while other key fields remain stable, the scanner inserts a title-variant offer linked to its own alias and marks the prior version superseded for current matching instead of retaining a stale confirmed identity. Superseded rows remain in public history. A new promotion window is distinct from a simple extension.

Hash inputs require deterministic normalization and a versioned canonical serialization.

## Source adapter contract

Adapters are isolated under `apps/scanner/src/sources/<source-id>/` and registered once in `sources/registry.ts`; the scanner, database persistence, matching, digest, bot, and scheduled workflow contain no adapter-specific schema. Each adapter implements the shared `SourceAdapter` contract:

- `listStores` and `selectStores`: discovering/refreshing stores with stable external ids, then selecting by the owner's derived geography or an explicit per-source override
- `listPublications`: listing publications with stable ids, title, source link, and declared validity/scope/channel
- `collectPublication`: politely fetching public content with conditional requests and returning either an unchanged stored checkpoint or a source-neutral snapshot of mapped `OfferRecord`s plus invalid-item errors and coverage counts; mapping and source-specific item schemas stay inside the adapter
- `assertPublicPathAllowed`: checking robots.txt for every exact path before requesting it
- Declaring `requiredPaths` for source-aware configuration

Each source has its own settings parser (`<PREFIX>_*` env overrides for local dry runs plus the persisted reviewed host) and its own independent enable/kill switch in `sources`. A scan loads enabled reviewed sources from the database and skips disabled or prohibited sources before creating adapters or making requests; an environment flag never re-enables a database-disabled source. One adapter failing must not prevent other sources from completing. The scanner records per-source checks with independent coverage/failure state.

Generic publication checkpointing stores content identity, parser version, HTTP validators (ETag/Last-Modified), aggregate counts, and source item counts. It does not assume any adapter's page/item JSON shape. Source responses, flyer pages, PDFs, and images are never retained.

Use minimal request rates, honest User-Agent identification, and conditional requests (ETag/Last-Modified) when supported. Never bypass authentication, CAPTCHAs, IP blocks, or explicit collection restrictions.

## Scanner pipeline

1. Load registered adapters, then resolve enabled, reviewed sources from the database (disabled/prohibited sources are skipped with zero requests).
2. Refresh store/publication metadata and start independent source-check records per source.
3. Fetch new publication content and compute content identity.
4. Revalidate stored page identities with conditional requests or content hashes. Unchanged publications update observation/coverage metadata without remapping offers; changed or new pages are parsed and their content identity, validators, and counts are stored without retaining source responses or flyer media.
5. Validate every external response and offer item with zod. Quarantine invalid items and record quality/completeness metrics.
6. Normalize descriptions and quantities; calculate unit prices and promotion arithmetic in code.
7. Resolve products and aliases. Exact identity requires evidence; unresolved candidates remain unresolved.
8. Persist offers, explicit conditions, store/online scopes, and historical observations in a set-based transaction per changed publication; commit the final publication run and content checkpoint in that same transaction.
9. Match active watches using structured criteria, channel, chain exclusions, location, price policy, and discovery decisions.
10. Aggregate generic results for presentation and group one digest per user/day.
11. Record delivery state and complete each source check with success/partial/failure status; per-source failure isolation keeps other sources and pending deliveries running.

Changed-publication persistence locks the publication row before reading existing offer families, preserves offer identity and title-version decisions in input order, then applies bounded multi-row writes for aliases, new offers, observations, supersession, and scopes. A failed persistence attempt rolls back its offers and completion checkpoint together; completed publications remain the crash-resume boundary. Snapshot collection prefers one bounded whole-publication response and falls back to guarded pagination when the source caps or exceeds that response size; inconsistent pagination retries a complete snapshot a bounded number of times. Fetch or persistence failures mark the publication run failed without replacing its prior checkpoint. Unchanged revalidation still updates observation and coverage metadata without remapping offers.

A multi-page flyer is one resumable extraction job, potentially involving several model calls. The LLM is never called once per user per watch item. Ambiguous classification work is cached/shared where it concerns public product facts.

## Product matching

Matching has two stages:

1. **Candidate generation:** indexed text/category/brand search can be broad and fuzzy.
2. **Decision:** structured mandatory attributes, comparable units, scope, and personal decisions are enforced deterministically.

`pg_trgm` or full-text search can assist candidate generation but cannot independently create an exact match. Accent/case/whitespace normalization is explicit and tested. Product facets unknown to the extractor remain unknown rather than being guessed.

Owner-confirmed aliases improve the shared catalogue during the owner-only phase. Merge/split correction tools are required before a large shared catalogue or invited users accumulate.

## Geographic and channel matching

For in-store offers, resolve the offer to eligible stores and intersect with stores permitted by the watch's location policy. National, regional, local, and single-store scopes all use this conceptual rule.

Online delivery uses delivery eligibility, not store radius. Online pickup uses eligible pickup stores. Online and in-store observations remain separate even for the same product and price.

## Notifications and failure semantics

Telegram delivery and PostgreSQL writes cannot be atomic. The implementation persists one logical digest per user/Rome date, its alert items, and Telegram-sized outbox chunks before calling `sendMessage`. A delivery is marked sent only after Telegram accepts it. Atomic, expiring delivery claims prevent overlapping ordinary scanner runs from sending the same chunk; abandoned claims become retryable. Marking a chunk sent and completing its parent digest is one transaction, and later runs reconcile fully delivered pending parents. If a crash occurs around `sendMessage`, this gives at-least-once behavior (a possible rare duplicate) rather than recording an unsent alert and losing it. Unique digest/item/match state deduplicates ordinary reruns; later alerts after a sent daily digest remain unassigned until the next Rome day. Pending outbox retries also run when source collection fails.

Telegram callback actions identify the intended match/watch item and are authorized against the verified sender plus explicit user id. A deal matched by multiple watches must not result in an arbitrary watch being paused or closed. Stale or inapplicable callbacks make no changes.

Source failures and stale coverage are visible to the owner. A failed source never silently becomes “no offers.”

## Bot and Mini App

The M2 owner-only bot is the complete first end-to-end interface:

- Onboarding and account CAP/radius/chain exclusions
- Structured exact/brand/generic creation, recurrence, targets, channel/location/discovery settings, and list/pause/resume/delete
- Daily digest and all-current-offer views; verified product-level links are tracked separately and publication URLs are not shown as misleading offer links
- Separate Keep/Reject, identity-verification, purchase, privacy, and confirmed-profile-deletion actions

Commands and webhook setup are in `docs/bot.md`; operational safeguards are in `docs/telegram-security.md`. Non-owner/private-chat violations are ignored silently without writes, incoming update payloads are not retained, and outbound responses are persisted for retry replay. Webhook registration permits only messages and callback queries.

The Mini App adds richer structured editing, preference management, history, catalogue corrections, and photo search. It does not block scanner/digest validation.

## Photos and flyer media

Uploaded photos are downscaled and stripped client-side, then validated/sanitized server-side before transient model processing. Client-side EXIF removal alone is not trusted. Enforce byte/type/rate limits and disclose third-party vision processing.

No uploaded photo is persisted by the application. Only confirmed structured fields are saved.

Flyer PDFs/images are fetched for extraction but never persisted or committed. Publication source URLs are stored with offers, but user-facing messages do not hyperlink them because a publication URL is not a product-specific link. Linking to verified individual product pages requires a separate adapter improvement. PDF crop storage, Telegram image uploads, and reverse-image search are out of scope.

## Security and privacy

- Verify Telegram `initData` on every Mini App API request as described in `docs/auth-telegram.md`.
- Validate Telegram webhook payloads and secret header.
- No endpoint accepts a user id from the client.
- RLS enabled on every table with no public policies; privileged server helpers still always scope private data by `userId`.
- Invite redemption, when introduced, is atomic and uses hashed, expiring, single-use tokens.
- Public offer/product history has no user identifiers and survives private-profile deletion.
- Backup retention and deletion semantics must be documented before invited users join.

## Operations

GitHub Actions runs the scanner directly; there is no cron HTTP endpoint. Scheduled workflows and free database services have operational limits that need periodic verification.

Persistent scans require `OWNER_TELEGRAM_ID`; a missing owner profile, zero successfully scanned stores/publications across all active sources, or matching/delivery failure makes the process fail visibly. Partial item, store, or single-source failures remain recorded and exit successfully as partial coverage while other sources complete. A scan never changes `sources.enabled`: disabling a source or marking its terms prohibited prevents collection, and `pnpm source:enable`/`source:disable`/`source:list` provide the non-SQL kill-switch controls. Pending digest deliveries are still retried after collection failure, but a failed collection does not create new matches from older offers. Equivalent store-specific offers are grouped for alerts and digest presentation so one commercial offer available at several stores appears once, while new-store availability remains a new alert.

Logs contain source/status/metrics only: no uploaded photos, secrets, private watch contents, offer samples, source titles, diagnostic filters, or raw flyer dumps. Local scans may request the detailed diagnostic JSON explicitly; scheduled scans use `pnpm --silent scan:summary`, which emits only operational metrics and fixed failure reasons. Backups, if introduced, require explicit encryption, access, retention, and deletion semantics rather than an unexamined database-dump artifact.
