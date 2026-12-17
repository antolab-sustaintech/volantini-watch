# Roadmap

Each milestone must produce a usable, verifiable increment. Do not build both candidate adapters or the full UI before validating one real end-to-end flow. Retailer names are intentionally generalized in public docs; see `docs/sources.md` for the candidate definitions.

## M0 — Source feasibility and domain documentation — completed 2026-12-09

- [x] Discard the obsolete draft schema and rewrite the domain/architecture documents.
- [x] Inspect real publications for both candidate chains using selected public sample stores.
- [x] Document the good-faith usage-conditions search and public host/endpoint review. Terms remain `terms_not_found`, so the limited-spike safeguards in `docs/sources.md` apply.
- [x] Verify `structured-json`'s store directory, stable ids, coordinates, store variation, publication links, and structured offer data.
- [x] Record Secondary Chain's store metadata, viewer/PDF structure, and unresolved regional-selection behavior.
- [x] Choose **`structured-json`**, avoiding PDF/vision extraction as the first critical dependency.
- [x] Prepare synthetic/minimal fixtures without committing complete flyers or images.

**Outcome:** M0 is complete for an owner-only `structured-json` technical spike. This is not a claim of legal clearance or production approval. An explicit prohibition discovered later is a stop, not a technical challenge to bypass.

## M1 — Foundation and `structured-json` extraction — completed 2026-12-09

- [x] pnpm workspace (`apps/web`, `apps/scanner`, `packages/shared`), lint, typecheck, Vitest, and `.env.example`.
- [x] Initial PostgreSQL migration based on `docs/domain.md` and the confirmed `structured-json` source shape.
- [x] Store/CAP import and source-check records.
- [x] `structured-json` adapter with polite fetching, checkpoints, independent enable/kill switch, pagination, and synthetic-fixture tests.
- [x] Parse structured offer fields directly; keep product canonicalization separate from source parsing.
- [x] Code-based normalization, multipack/promotion calculations, offer identity, eligible-store scopes, and historical observations.
- [x] `pnpm scan --dry --fixture` and ordinary rerun/idempotency tests.
- [x] Run and manually review a real selected-store publication using local source configuration.
- [x] Run the persistent scanner twice against an isolated test database and confirm `inserted`/`seen` behavior.

**Outcome:** the real publication yielded 243 valid offers and one ignored parent/group record. Unit prices were computed for 233 offers; unknown mechanics remained uncomputed. The first persistent run inserted 243 offers and the second reported 243 seen without duplicates. No source media was persisted.

## M2 — Owner-only matching and Telegram digest — implementation complete, live validation pending

- [x] Owner onboarding, CAP/default radius, account chain exclusions.
- [x] Structured exact/brand/generic watch management, recurrence, pause/resume/delete, privacy, and confirmed profile deletion.
- [x] Channel/location/chain filters, target-price behavior, and structured mandatory matching.
- [x] Direct, needs-verification, and alternative outcomes kept separate.
- [x] Keep/Reject, identity-verification, and one-time purchase callback actions.
- [x] Generic aggregation and one grouped Europe/Rome daily digest with source links and coverage warnings.
- [x] Explicit digest/delivery state, webhook retry deduplication, and safe ordinary retries.
- [ ] Configure the owner development bot/public HTTPS webhook and validate actual Telegram delivery.
- [ ] Complete one useful real week of owner digests.

**Done when:** the owner receives one useful real week of digests; false exact matches are treated as serious defects; normal reruns do not repeat alerts; private queries are scoped by user id. The implementation and automated validation are complete, but the milestone remains open until the two live-validation items finish.

## M3 — Secondary Chain as the second adapter

Current note (2026-12-17): the `carrefour` source attempt is blocked by an access-control challenge on its required `/robots.txt` request and remains unimplemented/unconfigured. The `nuxt-payload` adapter is implemented with fixtures/tests, passed the live dry run, and is configured/enabled under the owner-reviewed private scope. Candidate D in `docs/sources.md` remains the next promising alternative to validate.

- Resolve the supported public store/region selection flow before enabling the adapter.
- Refresh Secondary Chain store metadata from public store pages.
- Extract current publications from the public viewer/PDF using page batches and source-page references.
- Compare genuine regional/store variants rather than assuming selection parameters worked.
- Estimate and cap extraction cost; validate page `keyWords` only as auxiliary evidence.
- Confirm one adapter's failure does not affect `structured-json`.

**Done when:** Secondary Chain works through the same domain/matching pipeline with manually reviewed extraction and verified local scope, without source-specific shortcuts in core logic.

## M4 — Mini App, catalogue corrections, and photo search

### M4a — Mini App

- Verified `initData` APIs and structured watch editing.
- Preference/decision management and candidate verification.
- Current offers, all-offers views, and basic advertised-price history.
- Owner tools for aliases and product merge/split corrections.
- Online-source coverage only through separately reviewed public endpoints.

### M4b — Photo search

- Client downscale/EXIF removal plus server-side sanitization and request limits.
- Structured product identification and editable candidate confirmation.
- Separate actions for one-off offer search and saving a watch.
- Optional barcode support where available; no reverse-image corpus.

**Done when:** all APIs reject forged/stale auth; product corrections remain auditable; photos are not persisted by the application; only confirmed structured fields are saved.

## M5 — Analysis and more sources

- Charts/CSV export and transparent promotion-cadence statistics.
- Additional chains, online sources, or one-time retailer sale pages, one independently reviewed and shippable adapter at a time.
- Storage/retention review based on actual usage.
- Prediction experiments only after sufficient clean coverage; no ML requirement.

## M6 — Friends

- Atomic hashed single-use expiring invites.
- Reassess source terms/robots and operating exposure before inviting users.
- Authorization/isolation tests with a second Telegram account.
- Per-user rate limits and final privacy notice, including transient vision processing.
- Documented backup encryption/retention/deletion policy before storing friends' data.

**Done when:** a second account can join, sees only its own private data, and can delete it; shared public offer history remains non-personal.

## Explicitly deferred

Aggregator scraping, reverse-image search, stored flyer crops, native apps, public signup, per-item CAP/travel locations, advanced automatic taxonomy, and ML-based prediction.
