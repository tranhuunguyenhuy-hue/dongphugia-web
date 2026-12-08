select current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."sku" x where ("id") >= (1) and ("id") <= (7759)) = 3960
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."sku" x where ("id") >= (1) and ("id") <= (7759)) = '5c4a7fbd6569a399e6335e49a1220c3c'
  and (select count(*) from dpg_catalog."sku" x where ("id") >= (7760) and ("id") <= (13571)) = 2927
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."sku" x where ("id") >= (7760) and ("id") <= (13571)) = '4d01d1a747d7dc7906e1e2b38d952652' as ok
