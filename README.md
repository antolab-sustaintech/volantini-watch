# Volantini Watch

Owner-first Telegram deal tracker for Italian retail flyers and promotion pages. It supports exact-product and generic watches, local/store-specific and online offers, explicit promotion conditions, and long-term advertised-price history.

## Documentation

- [Domain rules](docs/domain.md) — watches, matching, preferences, offers, alerts, and history
- [Architecture](docs/architecture.md) — components, pipeline, data concepts, and delivery semantics
- [Source policy and feasibility](docs/sources.md) — candidate-chain status, terms, robots, and collection rules
- [Roadmap](docs/roadmap.md) — narrowly scoped, shippable milestones
- [Telegram authentication](docs/auth-telegram.md)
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

## License

This project is licensed under the [GNU Affero General Public License v3.0](LICENSE).
