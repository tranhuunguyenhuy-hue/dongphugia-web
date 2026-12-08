select (select count(*) = 1 from dpg_control.target_contract) and current_setting('TimeZone') = 'UTC'
  and (select pg_database_size(current_database()) + 3530752 + 8388608 <= t.hard_database_ceiling_bytes from dpg_control.target_contract t limit 1)
  and exists (select 1 from pg_class where oid = 'dpg_catalog.media'::regclass)
  and (select count(*) from dpg_catalog."media" x where ("id") >= (8324) and ("id") <= (12507)) = 0
  and (select count(*) from dpg_catalog."media" x where ("id") >= (12508) and ("id") <= (19894)) = 0 as ok
