-- Restrictive rollback: refuses while the history holds rows. Never DROP SCHEMA CASCADE.
do $rb$
begin
  if to_regclass('dpg_catalog.price_version') is null then raise exception 'M2_COMMERCIAL_ROLLBACK_NOTHING_TO_REMOVE'; end if;
  if exists (select 1 from dpg_catalog.price_version) then raise exception 'M2_COMMERCIAL_ROLLBACK_REFUSED_HISTORY_NOT_EMPTY'; end if;
end
$rb$;
drop table dpg_catalog.price_version;
