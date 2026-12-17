-- User-facing supermarket name. The reviewed host stays in base_url; display_name
-- is only a presentation label and never part of identity or matching.
alter table sources
  add column display_name text check (
    display_name is null or length(btrim(display_name)) between 1 and 120
  );

update sources set display_name = 'Esselunga' where id = 'pilot-chain';
