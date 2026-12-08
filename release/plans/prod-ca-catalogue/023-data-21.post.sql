select current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."legacy_document" x where ("legacy_document_id") >= (5889) and ("legacy_document_id") <= (24693)) = 4482
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."legacy_document_id"), '')) from dpg_catalog."legacy_document" x where ("legacy_document_id") >= (5889) and ("legacy_document_id") <= (24693)) = '0d008ea42b0ebcfb2c99fa4406ee1ef0' as ok
