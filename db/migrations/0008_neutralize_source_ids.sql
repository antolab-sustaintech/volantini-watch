-- Move the previously retailer-derived source ids to neutral implementation
-- ids while preserving every configured setting, display name, and historical
-- row. The old ids appear only here to migrate existing installations.
do $$
declare
  mapping record;
begin
  for mapping in
    select * from (values
      ('penny', 'nuxt-payload'),
      ('esselunga', 'structured-json')
    ) as m(old_id, new_id)
  loop
    if exists (select 1 from sources where id = mapping.new_id)
      and exists (select 1 from sources where id = mapping.old_id) then
      raise exception 'Both legacy source % and neutral source % exist; merge manually before migrating',
        mapping.old_id, mapping.new_id;
    end if;

    if exists (select 1 from sources where id = mapping.old_id) then
      insert into sources (id, enabled, terms_status, created_at, base_url, terms_reviewed_at, display_name)
      select mapping.new_id, enabled, terms_status, created_at, base_url, terms_reviewed_at, display_name
      from sources where id = mapping.old_id;

      update stores set source_id = mapping.new_id where source_id = mapping.old_id;
      update publications set source_id = mapping.new_id where source_id = mapping.old_id;
      update source_checks set source_id = mapping.new_id where source_id = mapping.old_id;
      update product_aliases set source_id = mapping.new_id where source_id = mapping.old_id;
      update chain_exclusions set source_id = mapping.new_id where source_id = mapping.old_id;

      delete from sources where id = mapping.old_id;
    end if;
  end loop;
end $$;

update offers
set offer_key = replace(
  offer_key,
  'volantini-watch:offer:v1:["penny"',
  'volantini-watch:offer:v1:["nuxt-payload"'
)
where offer_key like 'volantini-watch:offer:v1:["penny"%';

update offers
set title_base_offer_key = replace(
  title_base_offer_key,
  'volantini-watch:offer:v1:["penny"',
  'volantini-watch:offer:v1:["nuxt-payload"'
)
where title_base_offer_key like 'volantini-watch:offer:v1:["penny"%';

update alert_events
set commercial_key = replace(
  commercial_key,
  'volantini-watch:commercial:v1:["penny"',
  'volantini-watch:commercial:v1:["nuxt-payload"'
)
where commercial_key like 'volantini-watch:commercial:v1:["penny"%';

update offers
set offer_key = replace(
  offer_key,
  'volantini-watch:offer:v1:["esselunga"',
  'volantini-watch:offer:v1:["structured-json"'
)
where offer_key like 'volantini-watch:offer:v1:["esselunga"%';

update offers
set title_base_offer_key = replace(
  title_base_offer_key,
  'volantini-watch:offer:v1:["esselunga"',
  'volantini-watch:offer:v1:["structured-json"'
)
where title_base_offer_key like 'volantini-watch:offer:v1:["esselunga"%';

update alert_events
set commercial_key = replace(
  commercial_key,
  'volantini-watch:commercial:v1:["esselunga"',
  'volantini-watch:commercial:v1:["structured-json"'
)
where commercial_key like 'volantini-watch:commercial:v1:["esselunga"%';
