# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Semantic versioning will be used once executable releases begin.

## [Unreleased]

### Added

- Initial domain rules for exact, brand, and generic watches; flexible formats; persistent Keep/Reject preferences; identity verification; store/online scope; promotion conditions; aggregation; and recurring alerts.
- Revised architecture covering publication/content/extraction identity, source checks, historical offers, private user data, and Telegram delivery semantics.
- Source collection policy with per-endpoint review, polite-fetching requirements, and a limited owner-only `terms_not_found` spike policy.
- M0 source-feasibility findings for two candidate chains, with the structured-JSON candidate selected as Pilot Chain and retailer names generalized in public docs.
- Synthetic Pilot Chain store/offer fixtures containing no real source records or media.
- Telegram authentication and photo/offer-extraction guidance.
- AGPL-3.0 license and baseline ignore rules for secrets, build output, and temporary source downloads.
- M1 TypeScript/pnpm workspace with Next.js, scanner, shared utilities, exact dependency versions, linting, typechecking, and Vitest.
- Initial public-facts PostgreSQL migration, migration runner, CAP import, source checks, RLS, and repository idempotency tests.
- Generic Pilot Chain adapter with robots enforcement, polite HTTP retries/pacing, publication parsing, zod item validation, guarded pagination, and a dry-run product display filter.
- Integer-cent promotion calculations, quantity/unit-price parsing, deterministic offer identity, historical offer versions, and an offline `pnpm scan --dry --fixture` path.

### Removed

- Obsolete draft SQL migration and superseded root-level design documents.
- Concrete product-preference and public-sample-location examples from the documentation.

### Validation

- Parsed all JSON fixtures successfully.
- Checked local Markdown links successfully.
- Checked the repository for concrete personal examples, credentials, and downloaded flyer media.
- Validated a real Pilot Chain publication: 243 valid offers, one ignored parent/group record, and 233 computed unit prices.
- Verified persistent scanner idempotency with 243 insertions followed by 243 seen offers on the second run; 134 tests passed with the test database enabled.
