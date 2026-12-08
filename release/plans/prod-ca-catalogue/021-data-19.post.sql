select current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."legacy_content_public" x where ("product_id") >= (5050) and ("product_id") <= (9212)) = 1177
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."product_id"), '')) from dpg_catalog."legacy_content_public" x where ("product_id") >= (5050) and ("product_id") <= (9212)) = '27127877c6eb8fdd53d8cea987ddc145' as ok
