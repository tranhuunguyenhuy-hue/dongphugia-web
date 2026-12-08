select case when (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' then (current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."legacy_url_inventory" x where true) = 6019
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."path" collate "C"), '')) from dpg_catalog."legacy_url_inventory" x where true) = '8ba50962a0cd236df505db1a0267c7ab') else ((select count(*) = 1 from dpg_control.target_contract) and current_setting('TimeZone') = 'UTC'
  and (select pg_database_size(current_database()) + 1785856 + 8388608 <= t.hard_database_ceiling_bytes from dpg_control.target_contract t limit 1)
  and exists (select 1 from pg_class where oid = 'dpg_catalog.legacy_url_inventory'::regclass)
  and (select count(*) from dpg_catalog."legacy_url_inventory" x where true) = 0) end as ok
