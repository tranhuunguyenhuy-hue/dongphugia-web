select (select count(*) = 1 from dpg_control.target_contract) and current_setting('TimeZone') = 'UTC'
  and (select pg_database_size(current_database()) + 2072576 + 8388608 <= t.hard_database_ceiling_bytes from dpg_control.target_contract t limit 1)
  and exists (select 1 from pg_class where oid = 'dpg_catalog.content'::regclass)
  and (select count(*) from dpg_catalog."content" x where ("id") >= (5812) and ("id") <= (6975)) = 0
  and (select count(*) from dpg_catalog."content" x where ("id") >= (6976) and ("id") <= (7043)) = 0 as ok
