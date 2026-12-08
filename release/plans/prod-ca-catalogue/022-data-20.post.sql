select current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."legacy_content_public" x where ("product_id") >= (9214) and ("product_id") <= (13550)) = 1192
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."product_id"), '')) from dpg_catalog."legacy_content_public" x where ("product_id") >= (9214) and ("product_id") <= (13550)) = '3219ae3c167ade870318d9e3e576c202' as ok
