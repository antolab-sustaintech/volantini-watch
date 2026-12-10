-- M2: shared product identity, owner-only watches, matching, and delivery state.
-- Existing commercial facts are preserved; aliases are backfilled additively.

create table products (
  id                uuid primary key default gen_random_uuid(),
  category          text not null,
  category_key      text not null,
  brand             text,
  brand_key         text,
  product_line      text,
  product_line_key  text,
  variant           text,
  variant_key       text,
  facets            jsonb not null default '{}'::jsonb check (jsonb_typeof(facets) = 'object'),
  comparison_unit   text check (comparison_unit is null or comparison_unit in ('eur_per_kg', 'eur_per_l', 'eur_per_wash', 'eur_per_unit')),
  identity_key      text not null unique,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index products_criteria_idx on products (category_key, brand_key, comparison_unit);

create table product_aliases (
  id            uuid primary key default gen_random_uuid(),
  source_id     text not null references sources(id) on delete restrict,
  product_code  text not null,
  raw_title     text not null,
  product_id    uuid references products(id) on delete restrict,
  confirmed_at  timestamptz,
  created_at    timestamptz not null default now(),
  unique (source_id, product_code, raw_title),
  check ((product_id is null and confirmed_at is null) or (product_id is not null and confirmed_at is not null))
);
create index product_aliases_product_idx on product_aliases (product_id);
create index product_aliases_unresolved_idx on product_aliases (source_id, product_code) where product_id is null;

alter table offers add column product_alias_id uuid references product_aliases(id) on delete restrict;
alter table offers add column channel text not null default 'in_store' check (channel in ('in_store', 'online'));
alter table offers add column title_base_offer_key text;
alter table offers add column is_superseded boolean not null default false;

insert into product_aliases (source_id, product_code, raw_title)
select distinct publications.source_id, offers.product_code, offers.raw_title
from offers
join publications on publications.id = offers.publication_id;

update offers
set product_alias_id = product_aliases.id
from publications, product_aliases
where offers.publication_id = publications.id
  and product_aliases.source_id = publications.source_id
  and product_aliases.product_code = offers.product_code
  and product_aliases.raw_title = offers.raw_title;

alter table offers alter column product_alias_id set not null;
create index offers_alias_valid_idx on offers (product_alias_id, valid_to);
create index offers_channel_idx on offers (channel, valid_to);

-- Online delivery can be national or restricted to any number of CAP areas.
create table offer_delivery_scopes (
  id         uuid primary key default gen_random_uuid(),
  offer_id   uuid not null references offers(id) on delete cascade,
  scope_type text not null check (scope_type in ('national', 'cap')),
  cap        text references cap_centroids(cap) on delete restrict,
  check ((scope_type = 'national' and cap is null) or (scope_type = 'cap' and cap is not null))
);
create unique index offer_delivery_national_idx on offer_delivery_scopes (offer_id) where scope_type = 'national';
create unique index offer_delivery_cap_idx on offer_delivery_scopes (offer_id, cap) where scope_type = 'cap';

create table profiles (
  id                uuid primary key default gen_random_uuid(),
  telegram_user_id  text not null unique check (telegram_user_id ~ '^[1-9][0-9]{0,19}$'),
  telegram_chat_id  text not null check (telegram_chat_id ~ '^[1-9][0-9]{0,19}$'),
  cap               text references cap_centroids(cap) on delete restrict,
  radius_km         numeric(6,2) not null default 10 check (radius_km > 0 and radius_km <= 200),
  deletion_token    uuid,
  deletion_requested_at timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create table watch_items (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references profiles(id) on delete cascade,
  match_basis         text not null check (match_basis in ('exact', 'brand', 'generic')),
  product_id          uuid references products(id) on delete restrict,
  category            text,
  category_key        text,
  brand               text,
  brand_key           text,
  facets              jsonb not null default '{}'::jsonb check (jsonb_typeof(facets) = 'object'),
  comparison_unit     text not null check (comparison_unit in ('eur_per_kg', 'eur_per_l', 'eur_per_wash', 'eur_per_unit')),
  recurrence          text not null default 'recurring' check (recurrence in ('recurring', 'one_time')),
  target_unit_price   numeric(12,4) check (target_unit_price is null or target_unit_price > 0),
  target_behavior     text check (target_behavior is null or target_behavior in ('hard', 'highlight')),
  channel             text not null default 'in_store' check (channel in ('in_store', 'online', 'both')),
  location_mode       text not null default 'default' check (location_mode in ('default', 'custom', 'anywhere')),
  custom_radius_km    numeric(6,2) check (custom_radius_km is null or (custom_radius_km > 0 and custom_radius_km <= 200)),
  discovery_policy    text not null check (discovery_policy in ('strict', 'curated', 'open')),
  status              text not null default 'active' check (status in ('active', 'paused', 'closed')),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (id, user_id),
  check ((match_basis = 'exact' and product_id is not null) or (match_basis <> 'exact' and product_id is null)),
  check ((match_basis = 'brand' and category_key is not null and brand_key is not null)
      or (match_basis = 'generic' and category_key is not null and brand_key is null)
      or match_basis = 'exact'),
  check ((target_unit_price is null and target_behavior is null)
      or (target_unit_price is not null and target_behavior is not null)),
  check ((location_mode = 'custom' and custom_radius_km is not null)
      or (location_mode <> 'custom' and custom_radius_km is null))
);
create index watch_items_user_status_idx on watch_items (user_id, status);
create index watch_items_product_idx on watch_items (product_id) where product_id is not null;

create table chain_exclusions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references profiles(id) on delete cascade,
  watch_id   uuid,
  source_id  text not null references sources(id) on delete cascade,
  created_at timestamptz not null default now(),
  foreign key (watch_id, user_id) references watch_items(id, user_id) on delete cascade,
  check ((watch_id is null) or (user_id is not null))
);
create unique index chain_exclusions_account_idx on chain_exclusions (user_id, source_id) where watch_id is null;
create unique index chain_exclusions_watch_idx on chain_exclusions (user_id, watch_id, source_id) where watch_id is not null;
create index chain_exclusions_watch_lookup_idx on chain_exclusions (user_id, watch_id);

create table watch_preferences (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references profiles(id) on delete cascade,
  watch_id   uuid not null,
  product_id uuid references products(id) on delete cascade,
  brand_key  text,
  decision   text not null check (decision in ('keep', 'reject')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (watch_id, user_id) references watch_items(id, user_id) on delete cascade,
  check ((product_id is not null and brand_key is null) or (product_id is null and brand_key is not null))
);
create unique index watch_preferences_product_idx on watch_preferences (watch_id, product_id) where product_id is not null;
create unique index watch_preferences_brand_idx on watch_preferences (watch_id, brand_key) where brand_key is not null;

create table watch_identity_decisions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references profiles(id) on delete cascade,
  watch_id   uuid not null,
  alias_id   uuid not null references product_aliases(id) on delete cascade,
  decision   text not null check (decision in ('confirmed', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (watch_id, user_id) references watch_items(id, user_id) on delete cascade,
  unique (watch_id, alias_id)
);

create table watch_matches (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null references profiles(id) on delete cascade,
  watch_id             uuid not null,
  offer_id             uuid not null references offers(id) on delete cascade,
  outcome              text not null check (outcome in ('direct', 'needs_verification', 'alternative')),
  target_met           boolean,
  evidence_code        text not null,
  comparison_group     text,
  eligible_store_count integer not null default 0 check (eligible_store_count >= 0),
  is_current           boolean not null default true,
  promoted_from_alternative boolean not null default false,
  first_matched_at     timestamptz not null default now(),
  last_matched_at      timestamptz not null default now(),
  foreign key (watch_id, user_id) references watch_items(id, user_id) on delete cascade,
  unique (watch_id, offer_id),
  unique (id, user_id)
);
create index watch_matches_user_outcome_idx on watch_matches (user_id, outcome, last_matched_at);
create index watch_matches_offer_idx on watch_matches (offer_id);

create table alert_events (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid not null references profiles(id) on delete cascade,
  watch_id              uuid not null,
  match_id              uuid not null,
  commercial_key        text not null,
  scope_key             text not null,
  effective_unit_price  numeric(12,4),
  unit_price_unit       text check (unit_price_unit is null or unit_price_unit in ('eur_per_kg', 'eur_per_l', 'eur_per_wash', 'eur_per_unit')),
  effective_total_price_cents integer,
  total_base_quantity   numeric,
  quantity_unit         text check (quantity_unit is null or quantity_unit in ('g', 'kg', 'ml', 'l', 'pz', 'lavaggi')),
  valid_from            date,
  valid_to              date,
  created_at            timestamptz not null default now(),
  foreign key (watch_id, user_id) references watch_items(id, user_id) on delete cascade,
  foreign key (match_id, user_id) references watch_matches(id, user_id) on delete cascade,
  unique (watch_id, match_id, scope_key),
  unique (id, user_id)
);
create index alert_events_user_created_idx on alert_events (user_id, created_at);
create index alert_events_semantic_idx on alert_events (watch_id, commercial_key, scope_key, created_at desc);

create table digests (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references profiles(id) on delete cascade,
  digest_date date not null,
  status      text not null default 'pending' check (status in ('pending', 'sent')),
  created_at  timestamptz not null default now(),
  sent_at     timestamptz,
  unique (user_id, digest_date),
  unique (id, user_id)
);

create table digest_items (
  digest_id      uuid not null,
  user_id        uuid not null references profiles(id) on delete cascade,
  alert_event_id uuid not null,
  position       integer not null check (position >= 0),
  foreign key (digest_id, user_id) references digests(id, user_id) on delete cascade,
  foreign key (alert_event_id, user_id) references alert_events(id, user_id) on delete cascade,
  primary key (digest_id, alert_event_id),
  unique (alert_event_id),
  unique (digest_id, position)
);
create index digest_items_user_idx on digest_items (user_id, digest_id);

create table digest_deliveries (
  id                   uuid primary key default gen_random_uuid(),
  digest_id            uuid not null,
  user_id              uuid not null references profiles(id) on delete cascade,
  sequence             integer not null check (sequence >= 0),
  message_text         text not null,
  inline_keyboard      jsonb not null default '[]'::jsonb check (jsonb_typeof(inline_keyboard) = 'array'),
  status               text not null default 'pending' check (status in ('pending', 'sent')),
  telegram_message_id  text,
  attempt_count        integer not null default 0 check (attempt_count >= 0),
  last_attempt_at      timestamptz,
  last_error           text,
  claimed_at           timestamptz,
  claim_token          uuid,
  sent_at              timestamptz,
  foreign key (digest_id, user_id) references digests(id, user_id) on delete cascade,
  unique (digest_id, sequence)
);
create index digest_deliveries_pending_idx on digest_deliveries (user_id, status, sequence);

create table digest_source_checks (
  digest_id uuid not null,
  user_id   uuid not null references profiles(id) on delete cascade,
  check_id  uuid not null references source_checks(id) on delete cascade,
  foreign key (digest_id, user_id) references digests(id, user_id) on delete cascade,
  primary key (digest_id, check_id)
);

create table processed_telegram_updates (
  update_id              bigint primary key,
  user_id                uuid references profiles(id) on delete set null,
  response_kind          text check (response_kind is null or response_kind in ('message', 'callback')),
  response_text          text,
  response_inline_keyboard jsonb check (response_inline_keyboard is null or jsonb_typeof(response_inline_keyboard) = 'array'),
  processed_at           timestamptz not null default now()
);

-- Preserve Telegram retry deduplication without retaining private bot responses.
create function purge_telegram_responses_on_profile_delete() returns trigger
language plpgsql
as $$
begin
  update processed_telegram_updates set
    user_id = null, response_kind = null, response_text = null, response_inline_keyboard = null
  where user_id = old.id;
  return old;
end;
$$;

create trigger profiles_purge_telegram_responses
before delete on profiles
for each row execute function purge_telegram_responses_on_profile_delete();

alter table products enable row level security;
alter table product_aliases enable row level security;
alter table offer_delivery_scopes enable row level security;
alter table profiles enable row level security;
alter table watch_items enable row level security;
alter table chain_exclusions enable row level security;
alter table watch_preferences enable row level security;
alter table watch_identity_decisions enable row level security;
alter table watch_matches enable row level security;
alter table alert_events enable row level security;
alter table digests enable row level security;
alter table digest_items enable row level security;
alter table digest_deliveries enable row level security;
alter table digest_source_checks enable row level security;
alter table processed_telegram_updates enable row level security;
