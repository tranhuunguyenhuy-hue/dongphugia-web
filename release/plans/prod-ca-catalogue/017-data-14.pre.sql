select case when (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' then (current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."legacy_document" x where ("legacy_document_id") >= (24694) and ("legacy_document_id") <= (36390)) = 4530
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."legacy_document_id"), '')) from dpg_catalog."legacy_document" x where ("legacy_document_id") >= (24694) and ("legacy_document_id") <= (36390)) = 'e813bbce8ebfff2432d35bb00cfe90e4') else ((select count(*) = 1 from dpg_control.target_contract) and current_setting('TimeZone') = 'UTC'
  and (select pg_database_size(current_database()) + 1605632 + 8388608 <= t.hard_database_ceiling_bytes from dpg_control.target_contract t limit 1)
  and exists (select 1 from pg_class where oid = 'dpg_catalog.legacy_document'::regclass)
  and (select count(*) from dpg_catalog."legacy_document" x where ("legacy_document_id") >= (24694) and ("legacy_document_id") <= (36390)) = 0) end as ok
