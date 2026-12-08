select (select count(*) = 1 from dpg_control.target_contract) and current_setting('TimeZone') = 'UTC'
  and (select pg_database_size(current_database()) + 2080768 + 8388608 <= t.hard_database_ceiling_bytes from dpg_control.target_contract t limit 1)
  and exists (select 1 from pg_class where oid = 'dpg_catalog.legacy_content_public'::regclass)
  and (select count(*) from dpg_catalog."legacy_content_public" x where ("product_id") >= (9214) and ("product_id") <= (13550)) = 0 as ok
