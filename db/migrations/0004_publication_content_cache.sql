-- Cache only content identity, HTTP validators, and aggregate counts.
-- Publication responses and flyer media are never persisted.
create table publication_contents (
  publication_id  uuid primary key references publications(id) on delete cascade,
  parser_version  text not null,
  content_hash    text not null,
  item_found      integer not null check (item_found >= 0),
  accepted_count  integer not null check (accepted_count >= 0),
  rejected_count  integer not null check (rejected_count >= 0),
  ignored_count   integer not null check (ignored_count >= 0),
  page_count      integer not null check (page_count > 0),
  verified_at     timestamptz not null default now(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table publication_content_pages (
  publication_id  uuid not null references publication_contents(publication_id) on delete cascade,
  page_index      integer not null check (page_index >= 0),
  content_hash    text not null,
  etag            text,
  last_modified   text,
  primary key (publication_id, page_index)
);

alter table publication_contents enable row level security;
alter table publication_content_pages enable row level security;
