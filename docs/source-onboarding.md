# Source onboarding checklist

This is the end-to-end procedure for adding a first-party source. It applies to every new chain. Do not skip the policy/access checks to get an adapter working.

## Naming and privacy rules (do not violate)

- Source IDs and directories describe the **adapter implementation**, not the retailer: use neutral ids such as `structured-json` or `nuxt-payload`.
- Never commit retailer names, user-facing supermarket labels, or concrete hostnames into tracked code, tests, fixtures, env examples, or docs.
- Persist the reviewed origin in `sources.base_url` and the user-facing label in `sources.display_name` through configuration code/commands. Real names and hosts belong only in the database and gitignored local notes (`SOURCES.local.md` or `*.local.md`).
- Do not commit full flyer PDFs/images, complete source responses, real store/product datasets, secrets, cookies, or tokens.
- One isolated adapter under `apps/scanner/src/sources/<source-id>/` plus one registry entry. Scanning, mapping, matching, digest, bot, and scheduled-workflow code stay source-agnostic.

## 1. Policy/access review before any path request

1. Do a good-faith search for applicable terms/usage conditions and record URL/review date in local notes. Find the outcome:
   - `terms_not_found`: no known prohibition; limited owner-only spike safeguards apply.
   - `reviewed`: requires explicit owner approval/risk acceptance. Never self-assert this status.
   - `prohibited`: stop; leave disabled.
   Terms that restrict reproduction/copying without written authorization are not legal permission; treat them as an owner risk decision, not automatic approval.
2. Check `/robots.txt` for every exact origin before requesting any other path on that origin, including alternate hosts discovered later. Obey `Disallow`/`Allow` rules including `*` wildcards, `$` ends, and query strings. Do not use another URL/query to evade a rule.
3. Stop immediately on `401`, `403`, `429`, CAPTCHA/challenge pages, or explicit blocking. Never use proxies, browser-session bypasses, private/mobile APIs, credentials, embedded API tokens, or third-party scraper services.
4. Limit scope to publicly delivered, unauthenticated first-party endpoints/HTML/JSON needed for the adapter. Avoid other hosts unless their robots/terms are independently checked.

## 2. Feasibility research to complete

Record evidence (without committing raw responses):

1. **Store catalogue** — stable external store IDs, name/address/CAP/city/region, coordinates, banner/format if relevant, active/closed status, and how a store links to its flyers/publications.
2. **Publications** — request after selecting a store/region where applicable; stable publication ID/key, title, source URL, validity dates, and store/region/format linkage. Verify pagination/whole-response behaviour and request bounds.
3. **Offer content flow** — structured JSON, structured HTML/server payload, viewer data, or PDF/image vision. Confirm page references and offer fields:
   - `source_offer_id`, `product_code`, `raw_title`
   - base price, promo/loyalty/crossed price in minor units/currency
   - quantities/units/pack size; unit-price inputs
   - validity start/end
   - explicit promotion mechanics and conditions (loyalty/card, quantity, bundle)
   - organic/wholemeal only when explicitly provided
   - source page locator/provenance
   Unknown mechanics stay `UNKNOWN`; preserve raw facts and leave effective totals/unit prices uncomputed rather than guessing.
4. **Scope variation** — compare at least two genuinely different stores and, where relevant, regions/formats. Prove whether changing the input changes publications/offers; do not assume a parameter is honoured. Record national/regional/store scope facts.
5. **Content identity/conditional requests** — check ETag/Last-Modified support; define deterministic content-hash inputs and parser version so unchanged publications skip remapping. Use bounded guarded pagination if needed.
6. **Invalid/coverage signals** — validate every response/offer item with zod; quarantine invalid offer items with page/index/path errors without hiding source-level quality failures; record source checks/partial failures.
7. **Stop conditions** — if terms/robots/access control block the flow, or it requires an embedded API token/private API or unimplemented vision pipeline, do **not** fabricate an adapter. Record the exact blocker and leave the source unimplemented/disabled.

## 3. Implement the isolated adapter

1. Create `apps/scanner/src/sources/<source-id>/` with:
   - `client.ts` — sequential, rate-limited requests; honest User-Agent; robots cache; stop on access-control/429/challenge; bounded retries only for safe transient errors.
   - `schemas.ts` — zod validation of all external data.
   - parsing modules + `mapper.ts` — source facts to shared `OfferRecord`; use shared promotion/unit-price/identity utilities; compute arithmetic in code.
   - `settings.ts` — per-source `<NEUTRAL_ENV_PREFIX>_*` parser (`ENABLED`, `BASE_URL`, interval, optional store/publication filters) using shared base settings.
   - `adapter.ts` — implement `SourceAdapter` (`listStores`, `selectStores`/diagnostics, `listPublications`, robots-checked `collectPublication`, conditional/checkpoint handling, mapped offers, invalid-item errors, timing).
   - `fixture.ts` + `index.ts` exporting `defineSource` definition; registry entry in `sources/registry.ts`.
2. Enforce safe behaviours:
   - Check robots for every exact path immediately before each request.
   - Disabled/prohibited sources make zero requests; scans never re-enable them.
   - One source/store/publication failure is isolated; other sources and pending deliveries continue.
   - No source responses/media are retained; only extracted structured facts and source links.
3. Add synthetic fixtures under `fixtures/<source-id>/` (minimal synthetic field-shape data, no real values/products/stores/media). Add unit tests for parsing/validation, robots semantics, invalid-item quarantine, failure paths, unchanged-content skip, idempotent reruns, and disabled-source zero-request behaviour. Use shared utility tests where helpers change.

## 4. Validate

Run:

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm scan --dry --fixture --source <source-id> --summary-only
```

Run a minimal-scope live dry check only after robots/access checks pass. Prefer one store/publication filter via local env overrides if the owner's CAP/radius/watch coverage is not yet available:

```sh
pnpm scan --dry --source <source-id> --summary-only
```

Verify health, stores/publications/offers, rejection count, and unit-price counts. Compare two stores/regions as documented in step 2.

## 5. Configuration, enabling, and verification

After the owner explicitly accepts the terms-review outcome:

1. Apply migrations if a source-id/data migration was added: `pnpm db:migrate`.
2. Configure the reviewed origin and user-facing display name (checks robots for every required path):
   ```sh
   pnpm source:configure <source-id> <https origin> --name <supermarket> --reviewed
   ```
   Omit `--reviewed` only for an explicitly allowed `terms_not_found` limited-spike setup; never self-assert `reviewed`.
3. Inspect and enable if needed:
   ```sh
   pnpm source:list <source-id>
   pnpm source:enable <source-id>
   ```
4. Ensure the owner has a profile, CAP/radius, active watches, and no account/watch chain exclusion for the source.
5. Dry-run with the owner's geography or explicit local overrides, then run a persistent scan:
   ```sh
   pnpm scan --dry --source <source-id> --summary-only
   pnpm scan --summary-only
   ```
   Persistent scans require `OWNER_TELEGRAM_ID`; bot `/offers <watch-uuid>` re-runs matching on stored public offers, and daily digests are one per Europe/Rome day.
6. Re-run the persistent scan to confirm unchanged content is skipped and no duplicate offers/alerts appear. Keep the independent kill switch available:
   ```sh
   pnpm source:disable <source-id>
   ```

## 6. Update documentation

- Update tracked docs using neutral source ids only (status table, adapter findings, scope/mapping notes, deferrals).
- Keep real names/hosts in local gitignored notes and in the database only.
- Keep `.env.example`, README, and AGENTS env/command references current with neutral `<NEUTRAL_ENV_PREFIX>_*` names.
- Record migrations and source status changes in the changelog when behavior/state changes.
