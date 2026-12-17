# Owner-only Telegram bot

M2 uses the bot chat as the complete owner interface; the Mini App remains M4 work. The bot accepts only the Telegram user configured as `OWNER_TELEGRAM_ID`, only in a private chat. Other users are ignored silently.

## Local configuration

Keep credentials in the uncommitted `.env`. Required for live delivery are `DATABASE_URL`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `OWNER_TELEGRAM_ID`, and a public HTTPS `PUBLIC_APP_URL`. Use a separate development bot for manual testing.

After applying migrations and importing CAP centroids, deploy/start the web app at that HTTPS URL and run:

```sh
pnpm telegram:set-webhook
```

This registers `/api/telegram/webhook` with the secret token and only `message` and `callback_query` updates. It does not print credentials. The scanner can persist matches and an unsent outbox without a bot token; actual Telegram sending requires the token.

See [Telegram security](telegram-security.md) before live use.

## Onboarding and profile

- `/start` creates or resumes the owner profile.
- `/cap 00000` sets a CAP present in the imported centroid table.
- `/radius 10` sets the default radius in kilometres.
- `/chains` shows account chain-exclusion toggles. Exclusions affect notifications, never public offer collection.
- `/privacy` explains stored data and Telegram cloud-chat limitations.
- `/delete` creates a single-use, 15-minute confirmation request before deleting the profile and all private data. A newer request or cancellation invalidates the previous button. Shared commercial facts remain without a user id.

## Watches

Structured creation commands use pipe-separated fields:

```text
/watch exact category | brand | product line | meaningful variant | eur_per_kg
/watch brand category | brand | eur_per_kg
/watch generic category | eur_per_kg
```

Supported comparison units are `eur_per_kg`, `eur_per_l`, `eur_per_wash`, and `eur_per_unit`.

Creation and `/watch set <watch-uuid> ...` accept:

- `--recurrence recurring` or `--recurrence one_time`
- `--target 1.25:hard` or `--target 1.25:highlight`; `--target none` clears it
- `--channel in_store`, `--channel online`, or `--channel both`
- `--location default`, `--location anywhere`, or `--location custom:12.5`
- `--discovery strict`, `--discovery curated`, or `--discovery open`
- `--facet key=value` during creation; repeat for multiple facets. Alternatives require an explicit shared `intended_use` facet on the watched and candidate products; unknown intended use suppresses them.

Other operations:

- `/list` lists watches and their UUIDs.
- `/pause <watch-uuid>` and `/resume <watch-uuid>` control matching.
- `/watch set <watch-uuid> [options]` updates settings.
- `/watch delete <watch-uuid>` deletes one watch and its private state.
- `/watch exclude <watch-uuid> <source-id>` and `/watch include <watch-uuid> <source-id>` manage per-watch chain exclusions.
- `/offers <watch-uuid>` re-runs matching against already stored public offers, then lists current commercial offers including those hidden by generic digest aggregation. Equivalent store-specific rows are grouped, and each offer shows its supermarket name without store locations or distances. Creating or editing a watch no longer requires waiting for a new source-fetch scan before checking its stored-offer matches.
- `/candidates` lists the owner's current unresolved exact-watch candidates with the same confirmation buttons as the digest.

Exact watches create or reuse a canonical structured product. Source descriptions still start unresolved: matching text can create a **Da verificare** candidate but never a direct exact match. Confirming the callback associates the alias with the product. Brand watches return broader discovery directly: confirmed products match by structured category and brand, while unresolved descriptions also match when their normalized title contains both the category and brand phrases and no facet filter is required. Generic watches similarly return unresolved descriptions when the title contains the generic category phrase. Generic watches default to `open`; exact and brand watches default to `curated`. Identity and preference callbacks for paused watches or expired offers are rejected as stale.

Digest callbacks separate identity verification from personal Keep/Reject decisions. `Acquistato` closes an active one-time watch. Recurring watches remain active.

## Digest behavior

There is one logical digest per owner per Europe/Rome calendar day, split into multiple Telegram messages when length requires it and whenever an offer has action buttons. Each actionable offer gets its own message so its confirmation, preference, or purchase buttons belong only to that item. Exact and brand-watch offers are individual; generic offers show the best current offer per comparable brand/unit group. Conditions, computed unit prices, and supermarket names are explicit. Offer titles are not hyperlinked until a verified per-offer product URL exists; the publication URL remains stored as a source reference.

An ordinary rerun does not repeat alerts. New alerts arriving after a sent digest remain queued for the next Rome day. Pending deliveries are retried before they can be lost; a crash immediately after Telegram accepts a message can cause a rare duplicate.
