select current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."content" x where ("id") >= (1) and ("id") <= (2011)) = 1470
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."content" x where ("id") >= (1) and ("id") <= (2011)) = '90b1c37b9def20b2d2d3409af0a70ffa' as ok
