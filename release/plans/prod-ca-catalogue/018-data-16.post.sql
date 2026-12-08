select current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."content" x where ("id") >= (2012) and ("id") <= (5811)) = 1329
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."content" x where ("id") >= (2012) and ("id") <= (5811)) = 'cdc65252afe5f5e1068bed3b92855dad' as ok
