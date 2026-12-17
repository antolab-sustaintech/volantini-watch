# Source policy and feasibility

Retailer names and concrete hostnames are intentionally generalized in this public document. The two candidates are called **Pilot Chain** (structured JSON) and **Secondary Chain** (PDF/viewer). Reviewed endpoints must be revalidated when their adapters are configured.

## Policy

First-party chain/retailer sources are the default. Aggregator sources are excluded, including third-party scraper code that targets them.

A chain name is not a blanket approval. Every host and endpoint used by an adapter must pass this review:

1. A good-faith search for applicable usage conditions is documented. If terms are found, record the URL/review date and follow them. If they cannot be found, record `terms_not_found`; this alone does not indefinitely block a limited owner-only technical spike.
2. robots.txt checked for the exact host/path.
3. Public access only: no credentials, CAPTCHA bypass, IP-block evasion, or private app API abuse.
4. Request volume minimized and rate-limited; honest User-Agent; conditional requests when available.
5. Extracted commercial facts and source links only—no retained flyer PDFs/images.
6. Stable store/publication ids, dates, scope, and source-page references identified.
7. Partial failure and stale coverage are observable.
8. An independent enable/kill switch exists.

If terms clearly prohibit the intended automated collection, the adapter remains disabled unless permission is obtained. robots.txt permission alone is not legal authorization. Downloading a PDF rather than scraping HTML does not remove the need for review.

### When terms cannot be found

`terms_not_found` means **no known prohibition**, not “permitted” or “legally cleared.” A limited owner-only technical spike may proceed when the public robots rules allow the relevant paths and there is no discovered automation ban, provided that the adapter:

- Uses only public flyer/store endpoints needed for the spike—no accounts, private app APIs, or authenticated ecommerce flows.
- Makes one low-volume daily scan, avoids concurrent bursts, caches unchanged content, and backs off on errors/rate limits.
- Stops for the run on CAPTCHAs, access-control responses, or explicit blocking and never works around them.
- Stores only extracted facts and source links, not flyer media.
- Remains non-public and non-commercial, with an independent kill switch.
- Rechecks terms/robots before production use, adding friends, or expanding endpoint coverage.

## Source framework and commands

Each registered source is one isolated adapter plus one entry in `apps/scanner/src/sources/registry.ts`. The scanner iterates enabled sources and keeps an independent source check, coverage record, request pacing, and failure boundary for each one. One source failing or being blocked never stops another source or pending digest deliveries. Adding a chain does not require changes to matching, digest, bot, or scheduled-workflow code.

Operator inspection and configuration are available without SQL:

```sh
pnpm source:list                                   # registered + persisted state, paths, active flag
pnpm source:list <source-id>
pnpm source:configure <source-id> <https origin> [--reviewed] [--name <supermarket>]
pnpm source:enable <source-id>
pnpm source:disable <source-id>
```

For backward compatibility, `pnpm source:configure <https origin>` without a source id targets the original registered source. Configuration validates a plain HTTPS origin, checks the adapter's required paths against that origin's `/robots.txt`, refuses disallowed paths, then persists `base_url`, `terms_status`, `display_name` (the user-facing supermarket label shown in offers and digests), and `enabled` in `sources`. Nothing is written to the repository, and later runs read the reviewed host from the database. `terms_status = 'reviewed'` records an operator decision, never legal permission; `prohibited` blocks collection and cannot be enabled.

A scan never re-enables a disabled or prohibited source. The database `enabled` flag is the kill switch: `source:disable <source-id>` makes the next scan skip that source before creating an adapter or issuing any request. Environment `<PREFIX>_ENABLED=true` and `<PREFIX>_BASE_URL` overrides are for local dry runs when no database row exists / when reviewing a dry run, not to override a database kill switch. `source:enable` refuses an unconfigured source or one whose terms are `prohibited`.

### A. Point the existing Pilot Chain adapter at its reviewed host

The adapter knows one endpoint shape (`/services/istituzionale35/all-stores.json`, the store-selected flyer page, and the `digital-grid` JSON). Configure it once:

```sh
pnpm source:configure pilot-chain https://<reviewed-host> --name <supermarket>            # records terms_not_found
pnpm source:configure pilot-chain https://<reviewed-host> --reviewed --name <supermarket> # records an explicit review
pnpm scan --dry --source pilot-chain
```

### B. Add a different retailer (new adapter)

A different chain is **not** a configuration change: it has different endpoints, identifiers, and response shapes. Required lookups before writing any code:

1. **Terms and robots** — footer links such as *Condizioni d'uso*, *Note legali*, *Termini e condizioni*, plus `robots.txt` for the exact paths. Record the outcome as `terms_not_found`, `reviewed`, or `prohibited`. Never self-assert `reviewed` for a future chain without explicit owner approval.
2. **Public store catalogue** — endpoint, stable external ids, banners/formats, coordinates, address/CAP, active/closed state.
3. **Publications per store** — how a store selects its flyers, stable publication ids, validity dates, source links, and scope/channel variation.
4. **Structured offer content** — a JSON endpoint if one exists; otherwise HTML/viewer/PDF/page extraction with page references. Never store flyer media or complete source responses.
5. **Offer mapping** — stable source offer/product ids, raw title, price/currency facts, quantity/unit/pack parsing, explicit mechanics/conditions, validity, page locator, and quarantine rules for invalid items.
6. **Conditional requests and content identity** — ETag/Last-Modified if supported plus deterministic content-hash inputs; unchanged publications skip remapping.
7. **Scope behaviour** — compare at least two genuinely different stores and regions/formats to verify that changing the input actually changes publications/offers; do not assume it.
8. **Kill switch and failure isolation** — one adapter failing must not stop other sources; disabled sources make zero requests.

Then add one isolated directory under `apps/scanner/src/sources/<source-id>/` with a client, zod schemas, parsing/mapping, robots-checked adapter implementing `SourceAdapter`, `defineSource` export, and one registry entry. Add synthetic fixtures under `fixtures/<source-id>/` (never real flyer media or full responses), tests for parsing/validation/robots/invalid items/failure paths/unchanged reruns/disabled zero-request behavior, and documentation. Configure with `pnpm source:configure <source-id> ...`, inspect with `pnpm source:list`, and enable only after live checks pass. See the adapter contract in `docs/architecture.md`.

## Current source status (2026-12-17)

| Source | State | Notes |
| --- | --- | --- |
| `pilot-chain` | Implemented; limited owner-only spike | Structured JSON adapter and tests complete; `terms_not_found`; not production-enabled |
| `carrefour` | **Blocked / unusable right now** | `/robots.txt` returned HTTP 403 Cloudflare managed challenge; no adapter, configuration, or requests beyond that |
| `secondary-chain` | Candidate; partially investigated | Viewer/PDF flow and regional selection remain unresolved |
| Candidate D | Promising alternative; not implemented | Permissive robots; public store pages and per-store promotion URLs observed in sitemap; terms/content flow still to validate |
| Candidate E | Promising alternative; not implemented | Permissive robots; public store locator and offer/category pages with inline structured data observed; terms/scope still to validate |
| Candidate F/G | Accessible but lower priority | Permissive robots and some public store/promotion pages, but national flyer flow unclear or fragmented |

Concrete retailer names, hostnames, and probe evidence for candidates are kept in the gitignored `SOURCES.local.md` rather than tracked documentation. Before implementing any candidate, complete the same terms/robots/store/publication/offer/scope review as for the pilot source.

## Review status

Initial review: **2026-12-04**. Public-endpoint technical spike: **2026-12-09**.

A good-faith search did not locate applicable usage conditions. The public robots rules for the inspected flyer paths are permissive. The status is `terms_not_found`, not confirmation of permission.

No account, authenticated ecommerce flow, CAPTCHA, blocked endpoint, complete flyer download, or third-party scraper implementation was used. No flyer media was saved.

### `carrefour` source attempt — blocked 2026-12-17

The owner recorded a private, single-owner, non-commercial terms-risk decision for the `carrefour` source id on 2026-12-17. That operator decision is not legal permission and applies only to this source.

The first required policy request, `GET /robots.txt` against the primary reviewed origin, returned **HTTP 403** with a Cloudflare managed challenge (`cf-mitigated: challenge`, JavaScript/cookie challenge page). Collection stopped immediately: no further paths, alternate hosts, or browser/DevTools flow was attempted, and no challenge or access control was bypassed. Because robots could not be verified, the source was not configured, enabled, or implemented, and no adapter exists. Retry only if publicly delivered unauthenticated access becomes available normally; do not bypass the block.

### Where the review outcome is stored

The reviewed host and terms state live in the `sources` table (`base_url`, `terms_status`, `terms_reviewed_at`), never in the repository, because retailer hostnames are generalized in this public document. Record them once with:

```sh
pnpm source:configure <https origin> --name <supermarket>            # records terms_not_found
pnpm source:configure <https origin> --reviewed --name <supermarket> # records an explicit review
```

The command fetches `robots.txt` and refuses to persist a host whose required paths are disallowed. It cannot judge whether automated collection is permitted: that stays a human decision encoded by `--reviewed`. A source marked `prohibited` keeps the adapter disabled. Scans never re-enable a source that an operator disabled.

For daily scans, the scanner stores only per-publication content hashes, aggregate counts, and HTTP validators (ETag/Last-Modified). All stored pages are revalidated conditionally; an unchanged publication updates observation and coverage state without remapping offers. Pilot Chain publications are requested in one bounded response when the source returns all rows matching its declared item count, avoiding cross-page count drift; larger or capped responses fall back to guarded, retried pagination. Source responses, flyer pages, PDFs, and images are not retained.

Store selection is derived from the owner's CAP and radius against the public store catalogue, so no store list has to be maintained by hand. `PILOT_CHAIN_STORE_ABBREVS` remains an explicit override.

## Pilot decision

**Pilot Chain is selected for M1.** Its public store catalogue and offer grid expose structured JSON with stable ids, coordinates, prices, dates, and promotion mechanics. This allows a parser-first adapter and avoids making multimodal PDF extraction the first critical dependency.

Secondary Chain remains the second-source candidate. Its public viewer API provides publication/page metadata and a PDF, but the inspected weekly publication returned no structured product list, so it requires PDF/vision extraction and further store/regional-selection work.

## Pilot Chain findings

Public first-party paths reviewed:

- Flyer/promotions: `/it-it/promozioni/volantini.html`
- Stores: `/it-it/negozi.html`
- robots.txt: `/robots.txt`

### Public store catalogue

`GET {pilot-chain-host}/services/istituzionale35/all-stores.json`

The 2026-12-09 response contained 202 store records with:

- Stable short `abbrev` used by promotion URLs/APIs
- Name/description, city, province, CAP
- Latitude and longitude
- `closed`, brand/format flags, departments, and services

A single daily or less-frequent catalogue refresh is sufficient initially; opening hours and departments do not need to be imported.

### Store-selected publications and links

A public store selector is available as:

`{pilot-chain-host}/it-it/promozioni/volantini.<abbrev-lowercase>.html`

The returned page identifies the selected store and gives direct links for each promotion:

- Digital offer grid: `/it-it/promozioni/volantini/volantino-digitale.<promotion-slug>.<abbrev>.<promotion-id>.html`
- Browsable flyer where available: a separate `/volantino.<...>.html` link

The generic flyer HTML also exposes `data-cod-promo`, title, and validity dates. These ids and direct links satisfy the initial publication identity/source-link requirements.

### Public structured offers

Endpoint shape:

```text
GET {pilot-chain-host}/services/istituzionale35/digital-grid
    .condition:nav_menu
    .abbrev:{store-abbrev}
    .page:{zero-based-page}
    .rows:{page-size}
    .codPromo:{promotion-id}.json
```

The selected-store sample returned `status: OK`, `item_found`, and an `items` array. Item fields include:

- Stable product `code` and store/promotion-specific `id`
- Product `title`
- Base `prezzo` and `promozioni_prezzoPromo`
- Promotion start/end dates
- Percentage discount and complex/mechanic codes
- Multibuy fields such as `paghi`, `nonPaghi`, and `portiVia`
- Dietary/product flags such as biological and wholemeal

The adapter should parse these fields directly. Product canonicalization can remain a separate cached/shared step; no vision model is needed merely to read prices from this JSON.

### Store variation confirmed

For one sample promotion on 2026-12-09:

- Public sample Store A reported 244 items.
- Public sample Store B reported 237 items.
- The first 20 product codes overlapped substantially, while store/promotion-specific item ids differed.

This confirms that store scope cannot be discarded. Identical facts across stores may later be grouped into an eligible-store set, but grouping must be based on compared content rather than assumed from the promotion id.

### M1 implementation validation

The live selected-store review completed on 2026-12-09:

- 243 valid offers were normalized; one `Parent_` grouping record was explicitly ignored rather than misreported as malformed.
- Unit prices were computed for 233 offers using explicit quantities, per-unit sales, simple promotions, and supported multibuy rules.
- Conservative pagination used 50 items per page with sequential requests and a hard page limit.
- Two persistent runs against an isolated PostgreSQL database produced `inserted: 243` followed by `seen: 243`, with no duplicate offers.
- No source HTML, JSON response, flyer image, PDF, or temporary database was retained in the repository.

### Deferred Pilot Chain work

- Map additional promotion mechanic codes only after reviewing real examples; unknown mechanics remain uncomputed.
- Keep loyalty, stock, quantity, and other conditions explicit.
- Do not access the separate ecommerce host in the in-store pilot. Online delivery eligibility requires a separate later review.
- Recheck robots/terms before moving beyond the owner-only spike.

**Status:** selected M1 pilot under the limited-spike safeguards; not production-enabled.

## Secondary Chain findings

Public first-party paths reviewed:

- Weekly flyer page and store-information page on the primary retail host
- robots.txt: `/robots.txt`
- Store sitemap: `/s/it-IT/ricerca-negozio/sitemap.xml`

### Stores

The public store sitemap links regional/city pages and individual store pages. A city page shows the available stores; each detail page provides:

- Public address, CAP, region, and coordinates in JSON-LD
- A public Nuxt `_payload.json` containing stable `objectNumber` (format `IT<numeric-id>`) and marketing region metadata

This avoids relying on frontend API credentials for the initial store model. Store-page payload parsing still needs a small, tested adapter.

### Publications and viewer API

The flyer overview HTML exposes stable flyer UUIDs and current/upcoming validity labels. The public viewer uses:

```text
GET {viewer-api-host}/v4/flyer
    ?flyer_identifier={publication-uuid-or-slug}
    &region_id={region}
    &region_code={region}
    &store_id={numeric-store-id}
```

The inspected weekly publication returned:

- Stable UUID and separate publication/offer start/end dates
- A public PDF URL and file size (about 30.9 MB for that publication)
- 72 page records with numbers, dimensions, links, and search `keyWords`
- Region metadata
- An empty structured `products` list in that sample

Therefore, Secondary Chain needs PDF/page vision extraction rather than a simple product JSON parser. Page `keyWords` may help validation/search but must not be assumed to be complete or correctly scoped to each product.

The viewer API host's `/robots.txt` returned 404 during the spike (no published robots directives); a related public ESI host allowed all. These observations are recorded, not treated as legal permission.

### Regional behavior still unresolved

Requests for the same weekly UUID using two different store/region inputs returned the same region `65`, page-text hash, and PDF URL. This does **not** prove that the inputs were honored; it may be fallback/default behavior. Store-aware overview/viewer selection must be understood before claiming Secondary Chain local coverage.

### Deferred Secondary Chain work

- Determine the supported store/region selection flow without relying on private APIs or access workarounds.
- Compare two genuinely available regional publications and record eligible-store mapping.
- Prefer one PDF per new content version over downloading all page images.
- Estimate extraction cost/page batches and manually validate page references.
- Keep the secondary adapter disabled until those checks pass.

**Status:** second-source candidate; technical feasibility partially established, local scope and extraction cost still open.

## Fixtures and media

Tests use synthetic data or minimal factual field-shape excerpts. The synthetic fixtures in `fixtures/pilot-chain/` contain no real products, stores, prices, images, or complete source responses.

Do not commit complete flyer PDFs, page images, or product-image corpora. Do not use external scraper repositories as implementation references.

Publication source URLs are retained as provenance, but notifications do not display them as individual-product links. Linking to verified product pages requires source-supported URL extraction and review. Displaying a retailer-hosted image URL, if ever enabled, requires a separate terms/availability review; storing crops or uploading flyer media to Telegram is not part of the plan.
