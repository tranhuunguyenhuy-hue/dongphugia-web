select (select count(*) = 1 from dpg_control.target_contract) and current_setting('TimeZone') = 'UTC'
  and (select pg_database_size(current_database()) + 1220608 + 8388608 <= t.hard_database_ceiling_bytes from dpg_control.target_contract t limit 1)
  and exists (select 1 from pg_class where oid = 'dpg_catalog.attribute_value'::regclass)
  and (select count(*) from dpg_catalog."attribute_value" x where ("id") >= (22854) and ("id") <= (27310)) = 0 as ok
