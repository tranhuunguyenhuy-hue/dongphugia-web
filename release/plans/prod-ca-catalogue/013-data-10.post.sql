select case when (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' then (current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."attribute_value" x where ("id") >= (27311) and ("id") <= (35252)) = 4059
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."attribute_value" x where ("id") >= (27311) and ("id") <= (35252)) = 'e8865336d82f03f05d80861e54aec322'
  and (select count(*) from dpg_catalog."attribute_value" x where ("id") >= (35253) and ("id") <= (35710)) = 458
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."attribute_value" x where ("id") >= (35253) and ("id") <= (35710)) = 'e799d10ceecd62d4529887b7df98b0c7'
  and (select count(*) from dpg_catalog."content" x where ("id") >= (1) and ("id") <= (2011)) = 1470
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."content" x where ("id") >= (1) and ("id") <= (2011)) = '90b1c37b9def20b2d2d3409af0a70ffa') else (current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."attribute_value" x where ("id") >= (27311) and ("id") <= (35252)) = 4059
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."attribute_value" x where ("id") >= (27311) and ("id") <= (35252)) = 'e8865336d82f03f05d80861e54aec322'
  and (select count(*) from dpg_catalog."attribute_value" x where ("id") >= (35253) and ("id") <= (35710)) = 458
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."attribute_value" x where ("id") >= (35253) and ("id") <= (35710)) = 'e799d10ceecd62d4529887b7df98b0c7'
  and (select count(*) from dpg_catalog."content" x where ("id") >= (1) and ("id") <= (2011)) = 1470
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."content" x where ("id") >= (1) and ("id") <= (2011)) = '90b1c37b9def20b2d2d3409af0a70ffa') end as ok
