select case when (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' then (current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."sku" x where ("id") >= (7760) and ("id") <= (13571)) = 2927
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."sku" x where ("id") >= (7760) and ("id") <= (13571)) = '4d01d1a747d7dc7906e1e2b38d952652'
  and (select count(*) from dpg_catalog."code" x where true) = 7627
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."code" x where true) = 'a04a178d3501c70b40bf8b160aed7a78'
  and (select count(*) from dpg_catalog."code_conflict" x where true) = 6
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."brand" collate "C", x."market" collate "C", x."code_key" collate "C"), '')) from dpg_catalog."code_conflict" x where true) = 'a9b3d40c60dd0afd3362c0d44ba94e3a'
  and (select count(*) from dpg_catalog."price" x where true) = 4624
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."sku_id"), '')) from dpg_catalog."price" x where true) = '63db7dd450cdc64d01bcb7aa0d623a50') else (current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."sku" x where ("id") >= (7760) and ("id") <= (13571)) = 2927
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."sku" x where ("id") >= (7760) and ("id") <= (13571)) = '4d01d1a747d7dc7906e1e2b38d952652'
  and (select count(*) from dpg_catalog."code" x where true) = 7627
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."code" x where true) = 'a04a178d3501c70b40bf8b160aed7a78'
  and (select count(*) from dpg_catalog."code_conflict" x where true) = 6
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."brand" collate "C", x."market" collate "C", x."code_key" collate "C"), '')) from dpg_catalog."code_conflict" x where true) = 'a9b3d40c60dd0afd3362c0d44ba94e3a'
  and (select count(*) from dpg_catalog."price" x where true) = 4624
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."sku_id"), '')) from dpg_catalog."price" x where true) = '63db7dd450cdc64d01bcb7aa0d623a50') end as ok
