-- Harmonize the legacy structured source id to `esselunga` without dropping
-- public history or private references. Existing rows are moved in place so
-- offer/product/publication ids remain stable.
do $$
begin
  if exists (select 1 from sources where id = 'esselunga')
    and exists (select 1 from sources where id = 'pilot-chain') then
    raise exception 'Both legacy pilot-chain and esselunga sources exist; merge manually before migrating';
  end if;

  if exists (select 1 from sources where id = 'pilot-chain') then
    insert into sources (id, enabled, terms_status, created_at, base_url, terms_reviewed_at, display_name)
    select 'esselunga', enabled, terms_status, created_at, base_url, terms_reviewed_at, display_name
    from sources where id = 'pilot-chain';

    update stores set source_id = 'esselunga' where source_id = 'pilot-chain';
    update publications set source_id = 'esselunga' where source_id = 'pilot-chain';
    update source_checks set source_id = 'esselunga' where source_id = 'pilot-chain';
    update product_aliases set source_id = 'esselunga' where source_id = 'pilot-chain';
    update chain_exclusions set source_id = 'esselunga' where source_id = 'pilot-chain';

    delete from sources where id = 'pilot-chain';
  end if;
end $$;

-- Canonical identity/commercial keys embed the source id. Rewrite legacy keys
-- so unchanged offers are still recognized as seen and do not create duplicates
-- or spurious new alerts after the source rename.
update offers
set offer_key = replace(
  offer_key,
  'volantini-watch:offer:v1:["pilot-chain"',
  'volantini-watch:offer:v1:["esselunga"'
)
where offer_key like 'volantini-watch:offer:v1:["pilot-chain"%';

update offers
set title_base_offer_key = replace(
  title_base_offer_key,
  'volantini-watch:offer:v1:["pilot-chain"',
  'volantini-watch:offer:v1:["esselunga"'
)
where title_base_offer_key like 'volantini-watch:offer:v1:["pilot-chain"%';

update alert_events
set commercial_key = replace(
  commercial_key,
  'volantini-watch:commercial:v1:["pilot-chain"',
  'volantini-watch:commercial:v1:["esselunga"'
)
where commercial_key like 'volantini-watch:commercial:v1:["pilot-chain"%';
