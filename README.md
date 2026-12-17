# Volantini Watch

Owner-first Telegram deal tracker for Italian retail flyers and promotion pages. It supports exact-product and generic watches, local/store-specific and online offers, explicit promotion conditions, and long-term advertised-price history.

**M1 is complete** and the **M2 owner-only implementation is ready for live validation**: structured watches, deterministic matching, a secured Telegram bot, and persistent daily digest delivery are implemented. The milestone remains open until the owner configures Telegram and completes one useful real week of digests.

## Documentation

- [Domain rules](docs/domain.md) — watches, matching, preferences, offers, alerts, and history
- [Architecture](docs/architecture.md) — components, pipeline, data concepts, and delivery semantics
- [Source policy and feasibility](docs/sources.md) — candidate-chain status, terms, robots, and collection rules
- [Source onboarding checklist](docs/source-onboarding.md) — step-by-step process for adding a new first-party source
- [Roadmap](docs/roadmap.md) — narrowly scoped, shippable milestones
- [Telegram authentication](docs/auth-telegram.md)
- [Owner bot commands and setup](docs/bot.md)
- [Telegram operational security](docs/telegram-security.md)
- [Vision and extraction](docs/vision-prompt.md)
- [Changelog](CHANGELOG.md)

## Non-negotiable boundaries

- First-party sources by default; no aggregator dependency.
- No bypassing authentication, CAPTCHAs, bot blocks, or explicit collection prohibitions.
- Store commercial facts and source links, not flyer PDFs or images.
- Uploaded product photos are transient; only confirmed structured information is saved.
- Exact matches require product evidence, not merely fuzzy text similarity.
- Unit prices and promotion calculations are performed in code.
- Personal watches and decisions remain private; historical public offers contain no user identifiers.

## Development

Requirements: Node.js 22+ and pnpm 9+.

```sh
pnpm i
pnpm test
pnpm typecheck
pnpm lint
pnpm build
pnpm scan --dry --fixture
pnpm scan --dry --fixture --product fusilli
```

`--product` is a diagnostic dry-run display filter over source titles/codes. It is not the watchlist matcher and does not create alerts.

Sources are disabled by default. After reviewing the endpoint policy, configure the reviewed host and display name through the database command (or use the `.env.example` `<PREFIX>_*` overrides for a local dry run):

```sh
pnpm source:list
pnpm source:configure structured-json https://<reviewed-host> --name <supermarket>
pnpm source:disable structured-json    # kill switch
pnpm source:enable structured-json
```

Each registered source is one isolated adapter plus one registry entry; the scanner iterates enabled sources with independent checks and failure isolation. A database-disabled or terms-prohibited source is never re-enabled by an environment flag. Optional `structured-json` review limits include `STRUCTURED_JSON_STORE_ABBREVS` and `STRUCTURED_JSON_PROMOTION_IDS`. Do not commit `.env`.

For owner-only Telegram validation, also configure the Telegram variables and a public HTTPS `PUBLIC_APP_URL`, then follow [the bot setup](docs/bot.md). `pnpm telegram:set-webhook` registers only message/callback updates with the configured secret. Tests and fixture scans use mocks and need no Telegram credentials.

Database commands:

```sh
pnpm db:migrate
pnpm db:import-cap path/to/cap-lat-lon.csv
```

The CAP CSV header is exactly `cap,lat,lon`. PostgreSQL integration tests run when `TEST_DATABASE_URL` points to a database whose name contains `test`; otherwise they are skipped.

## License

This project is licensed under the [GNU Affero General Public License v3.0](LICENSE).
