select current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."relation" x where true) = 2563
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."relation" x where true) = 'ff4e0d7269e95930f276cbaf8a6b7888'
  and (select count(*) from dpg_catalog."legacy_link" x where true) = 6539
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."sku_id", x."legacy_product_id"), '')) from dpg_catalog."legacy_link" x where true) = 'f1d13f126cd3936458b5d4ac5fff44c2'
  and (select count(*) from dpg_catalog."exception" x where true) = 67
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."id"), '')) from dpg_catalog."exception" x where true) = '7b54b60ac659632b1f0b0eba3146c993' as ok
