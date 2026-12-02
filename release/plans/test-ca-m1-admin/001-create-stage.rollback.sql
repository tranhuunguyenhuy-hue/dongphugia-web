-- Restrictive rollback: refuses while any chunk is staged.
do $rb$
begin
  if to_regclass('dpg_catalog.import_stage') is null then raise exception 'STAGE_ROLLBACK_NOTHING_TO_REMOVE'; end if;
  if exists (select 1 from dpg_catalog.import_stage) then raise exception 'STAGE_ROLLBACK_REFUSED_TABLE_NOT_EMPTY'; end if;
end
$rb$;
drop table dpg_catalog.import_stage;
