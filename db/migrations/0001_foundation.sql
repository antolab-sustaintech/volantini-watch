-- M1 foundation: public source facts only. No user/profile tables yet.
create extension if not exists pgcrypto;

create table sources (
  id            text primary key,
  enabled       boolean not null default false,
  terms_status  text not null check (terms_status in ('terms_not_found', 'reviewed', 'prohibited')),
  created_at    timestamptz not null default now()
);

create table stores (
  id          uuid primary key default gen_random_uuid(),
  source_id   text not null references sources(id) on delete restrict,
  external_id text not null,
  name        text not null,
  description text,
  city        text,
  province    text,
  cap         text check (cap is null or cap ~ '^[0-9]{5}$'),
  lat         double precision not null,
  lon         double precision not null,
  is_closed   boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (source_id, external_id)
);
create index stores_source_active_idx on stores (source_id, is_closed);

create table cap_centroids (
  cap  text primary key check (cap ~ '^[0-9]{5}$'),
  lat  double precision not null,
  lon  double precision not null
);

create table publications (
  id            uuid primary key default gen_random_uuid(),
  source_id     text not null references sources(id) on delete restrict,
  store_id      uuid not null references stores(id) on delete restrict,
  external_id   text not null,
  slug          text,
  title         text not null,
  source_url    text not null unique,
  valid_from    date,
  valid_to      date,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (source_id, store_id, external_id),
  check (valid_from is null or valid_to is null or valid_from <= valid_to)
);
create index publications_store_idx on publications (store_id, valid_to);

create table source_checks (
  id                 uuid primary key default gen_random_uuid(),
  source_id          text not null references sources(id) on delete restrict,
  started_at         timestamptz not null default now(),
  finished_at        timestamptz,
  status             text not null default 'running' check (status in ('running', 'ok', 'partial', 'failed')),
  publications_seen  integer not null default 0 check (publications_seen >= 0),
  offers_seen        integer not null default 0 check (offers_seen >= 0),
  rejected_count     integer not null default 0 check (rejected_count >= 0),
  error_summary      text
);
create index source_checks_source_started_idx on source_checks (source_id, started_at desc);

create table publication_runs (
  check_id        uuid not null references source_checks(id) on delete cascade,
  publication_id  uuid not null references publications(id) on delete restrict,
  status          text not null check (status in ('running', 'ok', 'partial', 'failed')),
  pages_read      integer not null default 0 check (pages_read >= 0),
  item_count      integer not null default 0 check (item_count >= 0),
  rejected_count  integer not null default 0 check (rejected_count >= 0),
  error_summary   text,
  primary key (check_id, publication_id)
);

create table offers (
  id                           uuid primary key default gen_random_uuid(),
  publication_id               uuid not null references publications(id) on delete restrict,
  source_offer_id              text not null,
  product_code                 text not null,
  raw_title                    text not null,
  base_price_cents             integer not null check (base_price_cents >= 0),
  promo_price_cents            integer check (promo_price_cents is null or promo_price_cents >= 0),
  effective_total_price_cents  integer check (effective_total_price_cents is null or effective_total_price_cents >= 0),
  original_total_price_cents   integer check (original_total_price_cents is null or original_total_price_cents >= 0),
  effective_unit_price         numeric(12,4) check (effective_unit_price is null or effective_unit_price >= 0),
  unit_price_unit              text check (unit_price_unit is null or unit_price_unit in ('eur_per_kg', 'eur_per_l', 'eur_per_wash', 'eur_per_unit')),
  quantity                     numeric check (quantity is null or quantity > 0),
  quantity_unit                text check (quantity_unit is null or quantity_unit in ('g', 'kg', 'ml', 'l', 'pz', 'lavaggi')),
  pack_count                   integer check (pack_count is null or pack_count > 0),
  total_base_quantity          numeric check (total_base_quantity is null or total_base_quantity > 0),
  mechanic_code                text,
  paid_quantity                integer check (paid_quantity is null or paid_quantity > 0),
  received_quantity            integer check (received_quantity is null or received_quantity > 0),
  is_organic                   boolean,
  is_wholemeal                 boolean,
  conditions                   jsonb not null default '[]'::jsonb check (jsonb_typeof(conditions) = 'array'),
  valid_from                   date,
  valid_to                     date,
  offer_key                    text not null,
  first_seen                   timestamptz not null default now(),
  last_seen                    timestamptz not null default now(),
  unique (publication_id, offer_key),
  check (valid_from is null or valid_to is null or valid_from <= valid_to)
);
create index offers_product_code_idx on offers (product_code);
create index offers_valid_to_idx on offers (valid_to);
create index offers_source_offer_idx on offers (source_offer_id);

create table offer_stores (
  offer_id  uuid not null references offers(id) on delete cascade,
  store_id  uuid not null references stores(id) on delete restrict,
  primary key (offer_id, store_id)
);
create index offer_stores_store_idx on offer_stores (store_id, offer_id);

-- Deny all direct access to non-privileged roles. Server code still scopes all
-- future private data explicitly; these M1 tables contain public facts only.
alter table sources enable row level security;
alter table stores enable row level security;
alter table cap_centroids enable row level security;
alter table publications enable row level security;
alter table source_checks enable row level security;
alter table publication_runs enable row level security;
alter table offers enable row level security;
alter table offer_stores enable row level security;
