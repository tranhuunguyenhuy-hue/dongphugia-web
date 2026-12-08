select (select count(*) = 1 from dpg_control.target_contract) and current_setting('TimeZone') = 'UTC'
  and (select pg_database_size(current_database()) + 2146304 + 8388608 <= t.hard_database_ceiling_bytes from dpg_control.target_contract t limit 1)
  and exists (select 1 from pg_class where oid = 'dpg_catalog.sku'::regclass)
  and (select count(*) from dpg_catalog."sku" x where ("id") >= (1) and ("id") <= (7759)) = 0
  and (select count(*) from dpg_catalog."sku" x where ("id") >= (7760) and ("id") <= (13571)) = 0 as ok
