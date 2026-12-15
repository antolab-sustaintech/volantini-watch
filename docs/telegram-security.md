# M2 Telegram operational security

This checklist applies to the owner-only bot. Complete it before enabling the production webhook and after changes to Telegram handling.

## Privacy and data minimization

- [ ] Treat Telegram cloud chats as **not end-to-end encrypted**. Do not create watches for health, finances, identity, precise location, or other sensitive topics; avoid sensitive details in chat generally.
- [ ] Treat Telegram user ids and chat ids as pseudonymous personal data. Restrict their use to authentication, authorization, and delivery, and never expose them in client-controlled data or shared offer history.
- [ ] For webhook bookkeeping, store `update_id` and, when a response exists, only the outbound response needed for retry-safe replay. Do not retain raw update payloads, incoming message contents, or incoming callback payloads. Profile deletion purges response/user links but preserves opaque update ids for retry deduplication.

## Secrets and deployment

- [ ] Keep bot tokens, webhook secrets, and other credentials only in the local `.env`, Vercel environment variables, or GitHub Actions secrets as appropriate. Never commit them or place them in application/public URLs, source code, fixtures, or client bundles.
- [ ] Log only operational status and metrics. Never log tokens, authorization headers, webhook secret headers, raw Telegram payloads, private watch contents, or callback data.
- [ ] If a bot token is exposed, revoke/regenerate it immediately through BotFather, update every deployment secret, and verify the old token no longer works.

## Webhook admission

- [ ] Verify `X-Telegram-Bot-Api-Secret-Token` on every webhook request using a timing-safe comparison, with malformed and length-mismatched values rejected safely.
- [ ] Configure `allowed_updates` exactly as `["message","callback_query"]`; validate expected updates and ignore other update kinds without processing them.
- [ ] Accept bot interactions only from private chats. Silently ignore messages and callbacks from non-owner Telegram users and from non-private chats.
- [ ] Derive the owner identity from the verified Telegram sender and `OWNER_TELEGRAM_ID`; never trust a chat id, user id, or identity claim supplied as action data.

## Callbacks and messages

- [ ] Authorize every callback against the verified sender, then use an explicit server-side `userId` for every private-data query or mutation. Never accept `userId` from `callback_data`.
- [ ] Keep `callback_data` opaque and under 64 UTF-8 bytes. It may reference an intended action/item, but it is not proof of ownership or authorization.
- [ ] Reject stale, unknown, malformed, or inapplicable callback actions without changing watches, preferences, identity decisions, or delivery state. Telegram retries must remain safe.
- [ ] Escape all dynamic text used in Telegram HTML output, including watch text and extracted descriptions. Treat incoming Telegram and source text as untrusted.
- [ ] When links are enabled, send only verified source/product page links: do not upload, retain, or redistribute source PDFs or images through Telegram.

## Testing and operations

- [ ] Use a separate development bot and separate secrets for manual tests; never point the development bot at production credentials or webhook configuration.
- [ ] Do not create or require a second real Telegram account until M6 invite testing.
- [ ] Use mocked updates to test unknown/non-owner users, non-private chats, forged or missing webhook secrets, malformed callbacks, stale callbacks, repeated `update_id` values, and callbacks targeting another user's data. Verify rejected actions cause no writes.
