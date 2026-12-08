select (select count(*) = 1 from dpg_control.target_contract) and current_setting('TimeZone') = 'UTC'
  and (select pg_database_size(current_database()) + 3440640 + 8388608 <= t.hard_database_ceiling_bytes from dpg_control.target_contract t limit 1)
  and exists (select 1 from pg_class where oid = 'dpg_catalog.media'::regclass)
  and (select count(*) from dpg_catalog."media" x where ("id") >= (19895) and ("id") <= (48906)) = 0
  and (select count(*) from dpg_catalog."media" x where ("id") >= (48909) and ("id") <= (59124)) = 0 as ok
