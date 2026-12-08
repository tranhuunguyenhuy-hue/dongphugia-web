select case when (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' then (current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."legacy_content_public" x where ("product_id") >= (9214) and ("product_id") <= (13550)) = 1192
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."product_id"), '')) from dpg_catalog."legacy_content_public" x where ("product_id") >= (9214) and ("product_id") <= (13550)) = '3219ae3c167ade870318d9e3e576c202'
  and (select count(*) from dpg_catalog."legacy_document" x where ("legacy_document_id") >= (5889) and ("legacy_document_id") <= (24693)) = 4482
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."legacy_document_id"), '')) from dpg_catalog."legacy_document" x where ("legacy_document_id") >= (5889) and ("legacy_document_id") <= (24693)) = '0d008ea42b0ebcfb2c99fa4406ee1ef0') else (current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."legacy_content_public" x where ("product_id") >= (9214) and ("product_id") <= (13550)) = 1192
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."product_id"), '')) from dpg_catalog."legacy_content_public" x where ("product_id") >= (9214) and ("product_id") <= (13550)) = '3219ae3c167ade870318d9e3e576c202'
  and (select count(*) from dpg_catalog."legacy_document" x where ("legacy_document_id") >= (5889) and ("legacy_document_id") <= (24693)) = 4482
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."legacy_document_id"), '')) from dpg_catalog."legacy_document" x where ("legacy_document_id") >= (5889) and ("legacy_document_id") <= (24693)) = '0d008ea42b0ebcfb2c99fa4406ee1ef0') end as ok
