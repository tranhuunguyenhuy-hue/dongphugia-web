select case when (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' then (current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."legacy_content_public" x where ("product_id") >= (9214) and ("product_id") <= (13550)) = 1192
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."product_id"), '')) from dpg_catalog."legacy_content_public" x where ("product_id") >= (9214) and ("product_id") <= (13550)) = '3219ae3c167ade870318d9e3e576c202'
  and (select count(*) from dpg_catalog."legacy_document" x where ("legacy_document_id") >= (5889) and ("legacy_document_id") <= (24693)) = 4482
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."legacy_document_id"), '')) from dpg_catalog."legacy_document" x where ("legacy_document_id") >= (5889) and ("legacy_document_id") <= (24693)) = '0d008ea42b0ebcfb2c99fa4406ee1ef0') else ((select count(*) = 1 from dpg_control.target_contract) and current_setting('TimeZone') = 'UTC'
  and (select pg_database_size(current_database()) + 3743744 + 8388608 <= t.hard_database_ceiling_bytes from dpg_control.target_contract t limit 1)
  and exists (select 1 from pg_class where oid = 'dpg_catalog.legacy_content_public'::regclass)
  and (select count(*) from dpg_catalog."legacy_content_public" x where ("product_id") >= (9214) and ("product_id") <= (13550)) = 0
  and (select count(*) from dpg_catalog."legacy_document" x where ("legacy_document_id") >= (5889) and ("legacy_document_id") <= (24693)) = 0) end as ok
