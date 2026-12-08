select current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."attribute_value" x where ("id") >= (4135) and ("id") <= (22853)) = 4293
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."attribute_value" x where ("id") >= (4135) and ("id") <= (22853)) = 'f79e8feabc6ffdd5a5afbc5297bc0aa3' as ok
