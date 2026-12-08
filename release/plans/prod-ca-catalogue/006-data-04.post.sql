select current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."code" x where true) = 7627
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."code" x where true) = 'a04a178d3501c70b40bf8b160aed7a78'
  and (select count(*) from dpg_catalog."code_conflict" x where true) = 6
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."brand" collate "C", x."market" collate "C", x."code_key" collate "C"), '')) from dpg_catalog."code_conflict" x where true) = 'a9b3d40c60dd0afd3362c0d44ba94e3a'
  and (select count(*) from dpg_catalog."price" x where true) = 4624
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."sku_id"), '')) from dpg_catalog."price" x where true) = '63db7dd450cdc64d01bcb7aa0d623a50' as ok
