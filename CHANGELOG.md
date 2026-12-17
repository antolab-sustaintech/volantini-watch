# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Semantic versioning will be used once executable releases begin.

## [Unreleased]

### Added

- Chain-agnostic source registry/framework with isolated adapters, per-source settings, source-aware configure/list/enable/disable commands, and authoritative kill switches.
- `nuxt-payload` source adapter with synthetic fixtures/tests, owner-reviewed database configuration, and national weekly flyer/offer mapping.
- `embedded-json` source adapter with synthetic fixtures/tests, public city-payload store catalogue parsing, structured HTML price/loyalty/multibuy mapping, and content-hash checkpoints.
- Source onboarding checklist documenting terms/robots review, neutral naming, implementation contract, tests, configuration, and activation steps.
- Harmonized the legacy structured source id to `structured-json` (`STRUCTURED_JSON_*` env settings, adapter/fixture paths), with migration `0007` preserving existing sources, stores, publications, aliases, exclusions, offer identity keys, and alert commercial keys.

- Initial domain rules for exact, brand, and generic watches; flexible formats; persistent Keep/Reject preferences; identity verification; store/online scope; promotion conditions; aggregation; and recurring alerts.
- Revised architecture covering publication/content/extraction identity, source checks, historical offers, private user data, and Telegram delivery semantics.
- Source collection policy with per-endpoint review, polite-fetching requirements, and a limited owner-only `terms_not_found` spike policy.
- M0 source-feasibility findings for two candidate chains, with the structured-JSON candidate selected as `structured-json` and retailer names generalized in public docs.
- Synthetic `structured-json` store/offer fixtures containing no real source records or media.
- Telegram authentication and photo/offer-extraction guidance.
- AGPL-3.0 license and baseline ignore rules for secrets, build output, and temporary source downloads.
- M1 TypeScript/pnpm workspace with Next.js, scanner, shared utilities, exact dependency versions, linting, typechecking, and Vitest.
- Initial public-facts PostgreSQL migration, migration runner, CAP import, source checks, RLS, and repository idempotency tests.
- Generic `structured-json` adapter with robots enforcement, polite HTTP retries/pacing, publication parsing, zod item validation, guarded pagination, and a dry-run product display filter.
- Integer-cent promotion calculations, quantity/unit-price parsing, deterministic offer identity, historical offer versions, and an offline `pnpm scan --dry --fixture` path.
- M2 canonical product/alias migration with additive M1 backfill, private owner/watch/decision tables, current match state, semantic alert events, and RLS throughout.
- Owner-only Telegram onboarding and commands for CAP/radius, chain exclusions, structured watches, recurrence, targets, channel/location/discovery settings, lifecycle, privacy, and confirmed deletion.
- Secured Telegram webhook with timing-safe secret verification, zod updates, private-chat/owner authorization, opaque callbacks, retry deduplication, HTML escaping, and restricted webhook registration.
- Deterministic exact/brand/generic matching, needs-verification candidates, comparable hard-target alternatives, personal Keep/Reject, geographic/channel scope, and generic best-offer aggregation.
- One logical Europe/Rome daily digest with explicit conditions, source links, coverage warnings, and a persistent at-least-once Telegram outbox.
- Owner bot and Telegram operational-security documentation, plus a shared server-side DB workspace.
- Typed public-source attribution registry (GeoNames, CC BY 4.0) exported from the shared package, with Italian heading strings for a future attributions page.
- Reviewed source host persisted in `sources.base_url`/`terms_reviewed_at` through `pnpm source:configure <origin> [--reviewed]`, which checks robots.txt before enabling and keeps a prohibited source disabled.
- Geography-derived store selection for scans: the owner CAP and radius choose stores, with custom and anywhere watches supported and `STRUCTURED_JSON_STORE_ABBREVS` retained as an explicit override.
- Source onboarding documentation covering the reviewed-host bootstrap and the separate work required for a new retailer adapter.
- `/candidates` Telegram command for reviewing unresolved exact-watch candidates after the digest, with current/active/stale callback checks.
- Publication content-identity cache using HTTP validators and content hashes; unchanged publications update observation and coverage state without remapping offers.
- Scheduled scanner workflow with migrations, required-secret checks, concurrency control, timeout, and log-safe operational scan summaries that exclude offer samples, source titles, diagnostic filters, and raw errors.
- Cross-store alert grouping for equivalent offers, with a new alert only when availability changes.
- Log-safe scanner timing metrics for source fetching, offer mapping, persistence, matching, and Telegram delivery.
- User-facing supermarket labels in `sources.display_name`, configurable with `pnpm source:configure --name <supermarket>`.

### Fixed

- `nuxt-payload` no longer treats the source's time-of-day `open` flag as permanent store closure; only explicit renovation state excludes a store from scans, so evening runs still select eligible stores.
- `/offers` groups equivalent store-specific rows into one commercial offer and shows the supermarket name instead of store locations or distances. Daily digests likewise show the supermarket name instead of eligible-store details.
- Changed-publication offer persistence now locks the publication and batches aliases, offers, observations, supersession, scopes, and content pages instead of opening one transaction per offer. The final publication run and content checkpoint commit atomically, failed batches roll back without replacing prior checkpoints, and concurrent writers serialize without duplicate rows; this removes the per-offer round-trip cost that caused scheduled scans to exceed the workflow timeout.
- Publication source URLs are unique per store rather than globally, so store-specific publications that share a linked URL are collected instead of failing on the BER publication row.
- Inconsistent source pagination now retries a complete publication snapshot with at most three attempts without checkpointing partial content; fetch and persistence failures record the publication run as failed while preserving prior coverage.
- `structured-json` now requests a bounded whole-publication response when all rows fit, eliminating cross-page `item_found` drift for live-changing publications while retaining guarded, retried pagination for larger or capped responses.
- `pnpm db:migrate` builds workspace dependencies first, fixing fresh GitHub Actions checkouts where the database package had no `dist` output. Scheduled workflow actions were also updated off deprecated Node.js 20 runtimes.
- Digest messages isolate every offer that has action buttons, so its callback keyboard appears only beneath that offer instead of being combined with unrelated offers.
- Digest items show eligible shop names instead of only a store count.
- Generic and brand watches directly return unresolved offers whose normalized title contains their category phrase (and brand phrase for brand watches), without requiring manual exact-watch confirmation or a canonical product.
- Removed misleading publication-level hyperlinks from Telegram offer messages until verified individual product links are available.
- `/offers` now re-evaluates matching against stored public offers, so a newly created generic watch returns existing matching offers without waiting for another source scan.
- `/offers` lists each offer's eligible store names, city, and distance from the profile CAP centroid when available.
- Scans no longer re-enable their own source, restoring the database kill switch.
- Persistent scans fail visibly when collection finds no successful store/publication, the owner profile is missing, or matching/delivery fails. Failed collections do not create matches from older offers.

- Workspace packages are built before `next build`, so a bare `apps/web` build resolves `@volantini-watch/shared` and `@volantini-watch/db` (Vercel deployment).
- The configured owner receives an explicit `/start` hint instead of silence when no profile exists, and `OWNER_TELEGRAM_ID` is trimmed before authorization.
- Relative paths passed to `pnpm db:import-cap` resolve from the invoking directory instead of the scanner package directory.

### Removed

- Obsolete draft SQL migration and superseded root-level design documents.
- Concrete product-preference and public-sample-location examples from the documentation.

### Validation

- Parsed all JSON fixtures successfully.
- Checked local Markdown links successfully.
- Checked the repository for concrete personal examples, credentials, and downloaded flyer media.
- Validated a real `structured-json` publication: 243 valid offers, one ignored parent/group record, and 233 computed unit prices.
- Verified persistent scanner idempotency with 243 insertions followed by 243 seen offers on the second run; 134 tests passed with the test database enabled.
- M2: 238 tests passed with an isolated PostgreSQL database, including upgrade/backfill, user scoping/RLS, matching/geography, watch lifecycle, webhook retries, digest idempotency, and crash-after-send delivery recovery. Typecheck, lint, production build, and fixture dry-run also passed.
- Deployment: 255 tests pass with the test database enabled; typecheck, lint, and production build are clean.
- Neon PostgreSQL (EU) schema applied through `0003_source_config.sql`: 24 tables, row-level security on all of them, 4,736 CAP centroids imported, pooled and direct connection strings verified over TLS.
- Vercel production deployment verified in `fra1` with the pooled `DATABASE_URL`: homepage 200, unsigned webhook 401, signed webhook 200.
- Scanner batch persistence: all 294 tests passed with PostgreSQL enabled, covering atomic rollback, concurrent writers, normalized title collisions, idempotent reruns, and a 501-offer chunk-boundary publication; typecheck and lint are clean.
- Snapshot consistency: all 302 tests pass with PostgreSQL enabled, covering single-response publication fetching, guarded pagination fallback, bounded retry exhaustion, store-scoped publication URLs, and failed-run recording; typecheck and lint are clean.
