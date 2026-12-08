select current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."product" x where true) = 6420
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."product" x where true) = '2524acb0635c297ccd5d9d84ff646675' as ok
