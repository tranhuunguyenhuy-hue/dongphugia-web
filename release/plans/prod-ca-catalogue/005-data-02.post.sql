select case when (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' then (current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."product" x where true) = 6420
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."product" x where true) = '2524acb0635c297ccd5d9d84ff646675'
  and (select count(*) from dpg_catalog."sku" x where ("id") >= (1) and ("id") <= (7759)) = 3960
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."sku" x where ("id") >= (1) and ("id") <= (7759)) = '5c4a7fbd6569a399e6335e49a1220c3c') else (current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."product" x where true) = 6420
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."product" x where true) = '2524acb0635c297ccd5d9d84ff646675'
  and (select count(*) from dpg_catalog."sku" x where ("id") >= (1) and ("id") <= (7759)) = 3960
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."sku" x where ("id") >= (1) and ("id") <= (7759)) = '5c4a7fbd6569a399e6335e49a1220c3c') end as ok
