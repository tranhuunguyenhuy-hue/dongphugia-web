select (select count(*) = 1 from dpg_control.target_contract) and current_setting('TimeZone') = 'UTC'
  and (select pg_database_size(current_database()) + 3817472 + 8388608 <= t.hard_database_ceiling_bytes from dpg_control.target_contract t limit 1)
  and exists (select 1 from pg_class where oid = 'dpg_catalog.media'::regclass)
  and (select count(*) from dpg_catalog."media" x where ("id") >= (82084) and ("id") <= (91461)) = 0
  and (select count(*) from dpg_catalog."media" x where ("id") >= (91462) and ("id") <= (92861)) = 0
  and (select count(*) from dpg_catalog."attribute_value" x where ("id") >= (1) and ("id") <= (4134)) = 0 as ok
