# Domain rules

This document is the product contract. It supersedes the original draft schema and matching rules.

## 1. Products and identity

A canonical product has structured attributes rather than only a search string:

- Category and optional facets (for example pasta shape, wholemeal, organic claims)
- Brand and product line/name
- Meaningful variant/formulation
- Size/quantity and pack count as commercial-format attributes
- Optional barcode/GTIN
- Original descriptions and aliases from sources

Unknown attributes remain `null`; they are never invented. The original source description is retained for auditing and later reclassification.

A barcode identifies a retail package. Different formats can have different barcodes while belonging to the same flexible-size product family.

### Exact-product watches

“Exact” means the same brand, product line, and meaningful variant. It does **not** necessarily mean the same package size.

For example, a watch for a liquid laundry sanitizing additive **with softener** can match 1 L, 3 L, 5 L, or a multipack when the formulation is the same and total volume is clear. Offers are compared in EUR/L.

Different formulations, purposes, or physical variants are not exact. A spray is not the liquid additive; bedding sizes that change intended use remain distinct.

Format flexibility requires a meaningful common comparison unit. Do not create artificial comparisons between incompatible products.

### Generic and brand watches

- A brand watch has mandatory brand/category criteria, such as **Fusilli Marca A**.
- A generic watch has broad criteria, such as **Fusilli** or **Pasta**, with brand unrestricted unless excluded.
- Facets are recorded from the start even though advanced facet filters can be added later.

## 2. Watch configuration

Each watch item can define:

- Match basis: exact, brand, or generic
- Recurrence: `recurring` (constantly needed) or `one_time`
- Optional target unit price and behavior: `hard` filter or `highlight`
- Channel: `in_store`, `online`, or `both`
- Location behavior: account default, custom radius, or `anywhere`
- Additional chain exclusions
- Discovery policy: strict, curated, or open

The profile owns the CAP, default radius, and account-wide chain exclusions. Per-item CAPs and travel locations are out of scope for now.

Online delivery does not use the physical-store radius. Pickup offers use the eligible pickup stores.

## 3. Preferences and discovery

Keep/Reject decisions belong to a watch item and target a canonical brand or product, not one flyer occurrence. They remain editable and are deleted with the watch/profile.

| Discovery policy | Undecided options | Kept options | Rejected options |
| --- | --- | --- | --- |
| Strict (`Solo criteri richiesti`) | Alternatives are not introduced | Only required criteria are direct | Excluded |
| Curated (`Chiedimi prima`) | Shown as suggestions | Promoted to acceptable direct matches | Hidden |
| Open (`Categoria aperta`) | Direct matches immediately | Direct and explicitly preferred | Hidden |

Open is the default for generic watches: no onboarding or initial brand catalogue review. Keep does not turn an open watch into a whitelist. Ignoring feedback buttons leaves the watch unchanged.

Rejecting a brand for Pasta does not reject that brand for other categories or watches. Account chain exclusions and per-watch chain exclusions affect notifications, not historical collection.

### Identity verification is different from preference

A description that might refer to an exact product is **Da verificare**, not a direct exact match and not a known alternative.

- `È questo prodotto` confirms an identity association.
- `Non è questo prodotto` rejects that association.
- `Ignora` leaves it unresolved.

Keep/Reject on an alternative instead means “this is a different product I am or am not willing to buy.” Never conflate these two decision types.

During owner-only operation, confirmed identities can improve the shared catalogue. Multi-user governance is deferred until invites are introduced.

The M2 bot keeps exact identity conservative: creating an exact watch supplies structured canonical-product fields, while source aliases remain unresolved until confirmed through an identity callback. Generic and brand watches are deliberately broader discovery: an unresolved source description matches directly when its normalized title contains the requested category phrase, plus the brand phrase for a brand watch, and the watch has no structured facet requirements. Such a match remains linked to its unresolved alias and distinct evidence (`unresolved_generic_title` or `unresolved_brand_title`), never to a canonical product identity. Confirmed public aliases/products survive private-profile deletion because they contain no user id.

## 4. Offer scope and channel

### Physical stores

Every in-store offer conceptually resolves to a set of eligible stores:

- National: all chain stores
- Regional: chain stores in the specified regions
- Local: an explicit store group
- Single-store: one store

A user matches when eligible offer stores intersect stores allowed by the watch location settings. This handles cross-border regional offers correctly.

### Online

Online availability is separate from store scope:

- Delivery can be national or delivery-area/CAP dependent.
- Store pickup resolves to eligible pickup stores.
- Merchandise unit price excludes delivery fees.
- Delivery fees and minimum-spend conditions are displayed separately; they are never arbitrarily allocated across a hypothetical basket.

In-store and online prices remain separate historical series.

## 5. Prices and promotion mechanics

Offers preserve headline price, original price when present, total amount to pay, quantities, validity, and material conditions.

Where mechanics are unambiguous, code computes an effective unit price. Examples include 3×2, second item at 50%, and a fixed price when buying two.

Notifications must explicitly show applicable conditions:

- Required/paid/received quantity
- Total spend and total received quantity
- Loyalty-card requirement
- Minimum basket spend
- Stock or other material restrictions

There is no default quantity or total-spend limit for recurring watches. If mechanics or quantity are ambiguous, preserve the raw offer but do not invent a unit price or claim that a target is satisfied.

## 6. Matching and suggestions

Match outcomes are distinct:

1. **Direct:** mandatory product criteria and all watch filters are satisfied.
2. **Needs verification:** product identity is plausible but unresolved.
3. **Alternative:** definitely a different product but an acceptable-use substitute.
4. **Rejected/not a match:** excluded from notifications for that watch.

Fuzzy text search may generate candidates; it cannot establish exact identity by itself. Structured non-negotiable attributes are enforced in code.

Known alternatives must have the same intended use and a comparable unit price. M2 requires an explicit matching `intended_use` facet on both products; missing or unknown intended use suppresses the alternative. They also require a configured target used as a hard price threshold. Curated undecided alternatives appear separately, normally only when no direct match satisfies the target; open discovery promotes them to direct without requiring Keep. If an exact offer is available but too expensive, cheaper alternatives can accompany it.

Generic open watches already include different brands directly, so they do not need another generic alternatives section.

## 7. Aggregation and alerts

Aggregation affects presentation only, never retention.

- Exact watches: report every new eligible offer.
- Generic watches: show the best eligible current offer per brand within each genuinely comparable unit-price group, with a way to view all offers.
- Never rank incompatible products using an artificial common unit.

Alert rules:

- First eligible observation: notify.
- Same unchanged offer observed again: do not notify again.
- Lower price for the same product and scope: notify about the improvement.
- A new nearby eligible store: notify because availability changed.
- Simple validity extension of the same promotion: update it without another alert.
- A genuinely new promotion window after expiry: notify recurring watches again, even at the same price.
- A generic representative changes only because another offer expired: not a new alert by itself.

One-time watches close on `Acquistato`. Recurring watches remain active; an optional purchase snooze can be added later.

Digests are grouped once per user per Europe/Rome day. Ordinary scanner reruns must be idempotent. Once a daily digest is sent, genuinely later alerts remain queued for the next Rome day rather than creating supplementary same-day digests. Pending deliveries from earlier days are retried. Around a process crash, prefer a rare duplicate Telegram message over silently losing an alert.

## 8. Historical data

Store all validated offers from supported sources, regardless of watches, chain exclusions, or current notification eligibility.

Unchanged repeated observations update `last_seen`; they do not create artificial daily price points. Expired offers remain. Default retention is indefinite unless real storage requirements justify a documented aggregation/pruning policy.

Record source checks and extraction completeness. Absence of an offer is meaningful only when the relevant source was successfully covered.

This is advertised-offer history, not proof of daily retail price, sales, or stock availability. Descriptive cadence/statistics come before any prediction experiments.

## 9. Photo search

Photo search means:

> photo → structured product identification → candidate confirmation → current-offer search or saved watch

It does not mean reverse-image similarity against a stored flyer-image corpus. Searching once and creating a permanent watch are separate user choices.

Only confirmed structured product information is retained. Uploaded photos remain transient.

## 10. Private versus shared data

Private user data includes CAP/radius, watches, chain preferences, Keep/Reject decisions, identity decisions associated with a watch, and delivery state.

Shared historical data includes public stores, products, aliases, offers, scopes, source references, and source checks. It contains no user identifiers. Product classification must never be changed implicitly by a personal preference decision.
