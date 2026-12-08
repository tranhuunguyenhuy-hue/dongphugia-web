select (select count(*) = 1 from dpg_control.target_contract) and current_setting('TimeZone') = 'UTC'
  and (select pg_database_size(current_database()) + 1245184 + 8388608 <= t.hard_database_ceiling_bytes from dpg_control.target_contract t limit 1)
  and exists (select 1 from pg_class where oid = 'dpg_catalog.attribute_value'::regclass)
  and (select count(*) from dpg_catalog."attribute_value" x where ("id") >= (4135) and ("id") <= (22853)) = 0 as ok
