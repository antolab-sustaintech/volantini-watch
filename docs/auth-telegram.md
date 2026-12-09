# Telegram authentication and private data

## Mini App identity

The Mini App sends Telegram's signed raw `initData` on every API request:

```text
Authorization: tma <initData>
```

The server verifies it, validates the contained user with zod, resolves the internal profile, and scopes every private query by that profile id. No sessions, cookies, passwords, emails, names, or phone numbers are required.

Use Telegram's current official **Validating data received via the Mini App** documentation when implementing:

<https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app>

The HMAC `WebAppData` flow is sufficient for this application; third-party Ed25519 validation is optional. The implementation must:

1. Parse raw fields without trusting `initDataUnsafe`.
2. Build the data-check string exactly as Telegram specifies.
3. Validate encodings and lengths before timing-safe comparison.
4. Reject malformed JSON, duplicate/unexpected identity fields, and invalid/unsafe Telegram ids.
5. Validate `auth_date` for both excessive age and implausible future timestamps (allowing a small clock-skew tolerance).
6. Return a typed identity only after all checks pass; parsing failures become authentication failures, not uncaught exceptions.

A default maximum age of one hour is reasonable, but `initData` originates when the Mini App opens. The UI must handle expiry by asking the user to reopen/refresh the app rather than silently accepting stale data or leaving requests failing without explanation.

## Webhook

- Accept only expected, schema-validated Telegram update shapes.
- Verify `X-Telegram-Bot-Api-Secret-Token`.
- Restrict onboarding and private conversations to the intended private-chat flow.
- Make command/callback processing safe for Telegram retries.
- Callback data identifies the exact watch item/action; never trust a client-supplied internal user id.

## Owner onboarding

`OWNER_TELEGRAM_ID` identifies the initial owner. The first valid `/start` from that Telegram user creates the owner profile. Unknown users receive only a generic response.

The bot can support the first owner-only vertical slice before the Mini App exists.

## Invites (M6 only)

- Owner generates a Telegram deep link containing a random token of at least 128 bits.
- Only a hash of the token is stored.
- Tokens expire and are single-use.
- Validation, profile creation, and token consumption are atomic so concurrent `/start` messages cannot redeem the same invite twice.
- Invite/authorization logic does not change shared public offer history.

## Authorization rule

Every private-data query includes a `user_id` predicate derived from verified identity. No endpoint accepts a user id from the client.

Shared stores, products, publications, offers, scopes, and source checks contain no user identifiers. They are written only by scanner/owner-curation server flows and are not directly exposed to browser database clients.

RLS is enabled on every table with no public policies, but privileged server access is not a substitute for explicit user scoping and authorization tests.

## Deletion

`/delete` requires confirmation and deletes the profile plus private watches, preferences, identity decisions, invites, and delivery state through explicit cascades/helpers.

Public commercial facts and historical offers remain because they contain no personal data. Backup retention/deletion semantics must be documented before friends are invited; do not promise immediate erasure from backups that are designed to retain historical snapshots.
