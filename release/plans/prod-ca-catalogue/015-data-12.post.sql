select case when (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' then (current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."legacy_content_public" x where ("product_id") >= (126) and ("product_id") <= (5049)) = 1019
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."product_id"), '')) from dpg_catalog."legacy_content_public" x where ("product_id") >= (126) and ("product_id") <= (5049)) = '3019b0df398b739ab6bb36661c31bd62'
  and (select count(*) from dpg_catalog."legacy_content_public" x where ("product_id") >= (5050) and ("product_id") <= (9212)) = 1177
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."product_id"), '')) from dpg_catalog."legacy_content_public" x where ("product_id") >= (5050) and ("product_id") <= (9212)) = '27127877c6eb8fdd53d8cea987ddc145') else (current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."legacy_content_public" x where ("product_id") >= (126) and ("product_id") <= (5049)) = 1019
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."product_id"), '')) from dpg_catalog."legacy_content_public" x where ("product_id") >= (126) and ("product_id") <= (5049)) = '3019b0df398b739ab6bb36661c31bd62'
  and (select count(*) from dpg_catalog."legacy_content_public" x where ("product_id") >= (5050) and ("product_id") <= (9212)) = 1177
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."product_id"), '')) from dpg_catalog."legacy_content_public" x where ("product_id") >= (5050) and ("product_id") <= (9212)) = '27127877c6eb8fdd53d8cea987ddc145') end as ok
