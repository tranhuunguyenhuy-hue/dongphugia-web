-- Restrictive rollback (needs its own approval under step_approval). Explicit drops of the registered objects, the schema WITHOUT cascade and the two roles;
-- any unexpected object or dependency makes a statement fail and nothing is removed. Refuses while any table holds more rows than the seeded brand table.
do $rb$
declare n integer; r record; t text;
begin
  if not exists (select 1 from pg_namespace where nspname = 'dpg_catalog') then
    raise exception 'CATALOG_ROLLBACK_NOTHING_TO_REMOVE';
  end if;
  for t in select c.relname from pg_class c where c.relnamespace = to_regnamespace('dpg_catalog') and c.relkind = 'r' and c.relname <> 'brand' loop
    execute format('select count(*) from dpg_catalog.%I', t) into n;
    if n > 0 then raise exception 'CATALOG_ROLLBACK_REFUSED_TABLE_NOT_EMPTY:%', t; end if;
  end loop;
end
$rb$;
drop table dpg_catalog.eligibility_exception, dpg_catalog.change_log, dpg_catalog.import_batch, dpg_catalog.exception, dpg_catalog.media, dpg_catalog.price, dpg_catalog.legacy_link,
  dpg_catalog.code_conflict, dpg_catalog.code, dpg_catalog.sku, dpg_catalog.product, dpg_catalog.source_document, dpg_catalog.brand;
drop schema dpg_catalog;
drop role dpg_catalog_rw;
drop role dpg_catalog_ro;
