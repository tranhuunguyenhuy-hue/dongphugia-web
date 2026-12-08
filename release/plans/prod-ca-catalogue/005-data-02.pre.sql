select case when (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' then (current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."product" x where true) = 6420
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."product" x where true) = '2524acb0635c297ccd5d9d84ff646675'
  and (select count(*) from dpg_catalog."sku" x where ("id") >= (1) and ("id") <= (7759)) = 3960
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."sku" x where ("id") >= (1) and ("id") <= (7759)) = '5c4a7fbd6569a399e6335e49a1220c3c') else ((select count(*) = 1 from dpg_control.target_contract) and current_setting('TimeZone') = 'UTC'
  and (select pg_database_size(current_database()) + 3661824 + 8388608 <= t.hard_database_ceiling_bytes from dpg_control.target_contract t limit 1)
  and exists (select 1 from pg_class where oid = 'dpg_catalog.product'::regclass)
  and (select count(*) from dpg_catalog."product" x where true) = 0
  and (select count(*) from dpg_catalog."sku" x where ("id") >= (1) and ("id") <= (7759)) = 0) end as ok
