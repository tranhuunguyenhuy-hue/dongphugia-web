select current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."legacy_document" x where ("legacy_document_id") >= (36391) and ("legacy_document_id") <= (41078)) = 4601
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."legacy_document_id"), '')) from dpg_catalog."legacy_document" x where ("legacy_document_id") >= (36391) and ("legacy_document_id") <= (41078)) = '460501cf28568c8bef720c148e4f0d98'
  and (select count(*) from dpg_catalog."legacy_document" x where ("legacy_document_id") >= (41079) and ("legacy_document_id") <= (54080)) = 2592
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."legacy_document_id"), '')) from dpg_catalog."legacy_document" x where ("legacy_document_id") >= (41079) and ("legacy_document_id") <= (54080)) = '41d585125347d47066df5714fc28b532' as ok
