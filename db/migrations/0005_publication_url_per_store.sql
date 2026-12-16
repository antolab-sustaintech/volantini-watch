-- A publication URL belongs to a store-specific publication. Some source pages
-- link the same digital-grid URL under multiple stores, so global uniqueness
-- would reject valid store publications and hide their coverage.
alter table publications drop constraint publications_source_url_key;

alter table publications
  add constraint publications_store_source_url_key
  unique (source_id, store_id, source_url);
