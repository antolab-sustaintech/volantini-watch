# Architecture

## Status and boundaries

M0 validated the domain concepts in `docs/domain.md`. The M1 foundation migration is now `db/migrations/0001_foundation.sql`; it contains public source facts only and no user/profile tables. The structured Pilot Chain adapter, live selected-store validation, offline dry-run, and two-run persistence/idempotency checks are complete.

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
- `apps/scanner`: standalone scheduled Node process with source checkpoints and per-source failure isolation.
- `packages/shared`: schemas, normalization, product/offer types, promotion calculations, matching, and scope logic.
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

Offer identity includes source description, channel, geographic/store scope, price mechanics, conditions, and validity. Repeated scans update observation metadata rather than duplicating facts. A new promotion window is distinct from a simple extension.

Hash inputs require deterministic normalization and a versioned canonical serialization.

## Source adapter contract

The final TypeScript types will be validated against real sources, but each adapter needs to support:

- Discovering and refreshing stores with stable external ids
- Listing publications and their declared validity/scope/channel
- Fetching public content politely
- Supplying source locators such as publication URL and page number
- Recording coverage and partial failures

Each adapter has an independent enable/kill switch. One adapter failing must not prevent other sources from completing.

Use minimal request rates, honest User-Agent identification, and conditional requests (ETag/Last-Modified) when supported. Never bypass authentication, CAPTCHAs, IP blocks, or explicit collection restrictions.

## Scanner pipeline

1. Load enabled, reviewed sources.
2. Refresh store/publication metadata and start source-check records.
3. Fetch new publication content and compute content identity.
4. Skip unchanged extraction identities; otherwise extract in page/batch jobs as needed.
5. Validate every external response and offer item with zod. Quarantine invalid items and record quality/completeness metrics.
6. Normalize descriptions and quantities; calculate unit prices and promotion arithmetic in code.
7. Resolve products and aliases. Exact identity requires evidence; unresolved candidates remain unresolved.
8. Persist offers, explicit conditions, store/online scopes, and historical observations.
9. Match active watches using structured criteria, channel, chain exclusions, location, price policy, and discovery decisions.
10. Aggregate generic results for presentation and group one digest per user/day.
11. Record delivery state and complete source checks with success/partial/failure status.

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

Telegram delivery and PostgreSQL writes cannot be atomic. The implementation uses explicit digest/delivery state and deduplication for normal retries. If a crash occurs around `sendMessage`, prefer at-least-once behavior (a possible rare duplicate) over recording an unsent alert and losing it.

Telegram callback actions identify the intended watch item. A deal matched by multiple watches must not result in an arbitrary watch being paused or closed.

Source failures and stale coverage are visible to the owner. A failed source never silently becomes “no offers.”

## Bot and Mini App

The owner-only bot is sufficient for the first end-to-end slice:

- Onboarding and account CAP/radius
- Basic exact/generic watch creation and list/pause/delete
- Daily digest and source-page links
- Keep/Reject and identity-verification actions

The Mini App adds structured watch editing, preference management, current offers, history, catalogue corrections, and photo search. It does not need to block the first scanner/digest validation.

## Photos and flyer media

Uploaded photos are downscaled and stripped client-side, then validated/sanitized server-side before transient model processing. Client-side EXIF removal alone is not trusted. Enforce byte/type/rate limits and disclose third-party vision processing.

No uploaded photo is persisted by the application. Only confirmed structured fields are saved.

Flyer PDFs/images are fetched for extraction but never persisted or committed. Notifications link to the original source/page. PDF crop storage, Telegram image uploads, and reverse-image search are out of scope.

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

Logs contain source/status/metrics only: no uploaded photos, secrets, private watch contents, or raw flyer dumps. Backups, if introduced, require explicit encryption, access, retention, and deletion semantics rather than an unexamined database-dump artifact.
