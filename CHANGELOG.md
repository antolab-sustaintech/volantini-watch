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

### Removed

- Obsolete draft SQL migration and superseded root-level design documents.
- Concrete product-preference and public-sample-location examples from the documentation.

### Validation

- Parsed all JSON fixtures successfully.
- Checked local Markdown links successfully.
- Checked the repository for concrete personal examples, credentials, and downloaded flyer media.
