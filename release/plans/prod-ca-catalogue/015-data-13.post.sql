select current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."attribute_value" x where ("id") >= (22854) and ("id") <= (27310)) = 4457
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."attribute_value" x where ("id") >= (22854) and ("id") <= (27310)) = 'a89a66ff8f059d40376189430b36f0a4' as ok
