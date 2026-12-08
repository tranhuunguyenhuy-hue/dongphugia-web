select current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."legacy_content_public" x where ("product_id") >= (126) and ("product_id") <= (5049)) = 1019
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."product_id"), '')) from dpg_catalog."legacy_content_public" x where ("product_id") >= (126) and ("product_id") <= (5049)) = '3019b0df398b739ab6bb36661c31bd62' as ok
