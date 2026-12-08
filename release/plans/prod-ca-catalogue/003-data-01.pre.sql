select (select count(*) = 1 from dpg_control.target_contract) and current_setting('TimeZone') = 'UTC'
  and (select pg_database_size(current_database()) + 3325952 + 8388608 <= t.hard_database_ceiling_bytes from dpg_control.target_contract t limit 1)
  and exists (select 1 from pg_class where oid = 'dpg_catalog.brand'::regclass)
  and (select count(*) from dpg_catalog."brand" x where true) = 0
  and (select count(*) from dpg_catalog."import_batch" x where true) = 0
  and (select count(*) from dpg_catalog."source_document" x where true) = 0
  and (select count(*) from dpg_catalog."attribute_def" x where true) = 0
  and (select count(*) from dpg_catalog."attribute_applicability" x where true) = 0 as ok
