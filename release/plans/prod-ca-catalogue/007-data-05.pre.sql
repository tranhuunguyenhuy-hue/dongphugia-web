select (select count(*) = 1 from dpg_control.target_contract) and current_setting('TimeZone') = 'UTC'
  and (select pg_database_size(current_database()) + 2048000 + 8388608 <= t.hard_database_ceiling_bytes from dpg_control.target_contract t limit 1)
  and exists (select 1 from pg_class where oid = 'dpg_catalog.price_version'::regclass)
  and (select count(*) from dpg_catalog."price_version" x where ("id") >= (1) and ("id") <= (5109)) = 0
  and (select count(*) from dpg_catalog."price_version" x where ("id") >= (5110) and ("id") <= (7206)) = 0
  and (select count(*) from dpg_catalog."voucher" x where true) = 0 as ok
