select case when (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' then (current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."legacy_content_public" x where ("product_id") >= (126) and ("product_id") <= (5049)) = 1019
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."product_id"), '')) from dpg_catalog."legacy_content_public" x where ("product_id") >= (126) and ("product_id") <= (5049)) = '3019b0df398b739ab6bb36661c31bd62'
  and (select count(*) from dpg_catalog."legacy_content_public" x where ("product_id") >= (5050) and ("product_id") <= (9212)) = 1177
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."product_id"), '')) from dpg_catalog."legacy_content_public" x where ("product_id") >= (5050) and ("product_id") <= (9212)) = '27127877c6eb8fdd53d8cea987ddc145') else ((select count(*) = 1 from dpg_control.target_contract) and current_setting('TimeZone') = 'UTC'
  and (select pg_database_size(current_database()) + 3932160 + 8388608 <= t.hard_database_ceiling_bytes from dpg_control.target_contract t limit 1)
  and exists (select 1 from pg_class where oid = 'dpg_catalog.legacy_content_public'::regclass)
  and (select count(*) from dpg_catalog."legacy_content_public" x where ("product_id") >= (126) and ("product_id") <= (5049)) = 0
  and (select count(*) from dpg_catalog."legacy_content_public" x where ("product_id") >= (5050) and ("product_id") <= (9212)) = 0) end as ok
