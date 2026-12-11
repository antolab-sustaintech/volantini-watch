-- The reviewed source host lives in the database, so adapters never hardcode a
-- retailer hostname in the public repository. terms_status gates automation.
alter table sources
  add column base_url text check (base_url is null or base_url ~ '^https://[a-z0-9][a-z0-9.-]*$'),
  add column terms_reviewed_at timestamptz;
