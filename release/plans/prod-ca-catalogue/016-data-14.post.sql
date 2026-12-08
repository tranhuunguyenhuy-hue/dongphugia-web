select current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."attribute_value" x where ("id") >= (27311) and ("id") <= (35252)) = 4059
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."attribute_value" x where ("id") >= (27311) and ("id") <= (35252)) = 'e8865336d82f03f05d80861e54aec322'
  and (select count(*) from dpg_catalog."attribute_value" x where ("id") >= (35253) and ("id") <= (35710)) = 458
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."attribute_value" x where ("id") >= (35253) and ("id") <= (35710)) = 'e799d10ceecd62d4529887b7df98b0c7' as ok
