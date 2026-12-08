select case when (select environment from dpg_control.target_contract limit 1) = 'preview_synthetic' then (current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."legacy_document" x where ("legacy_document_id") >= (24694) and ("legacy_document_id") <= (36390)) = 4530
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."legacy_document_id"), '')) from dpg_catalog."legacy_document" x where ("legacy_document_id") >= (24694) and ("legacy_document_id") <= (36390)) = 'e813bbce8ebfff2432d35bb00cfe90e4') else (current_setting('TimeZone') = 'UTC'
  and (select count(*) from dpg_catalog."legacy_document" x where ("legacy_document_id") >= (24694) and ("legacy_document_id") <= (36390)) = 4530
  and (select md5(coalesce(string_agg(to_jsonb(x)::text, E'\n' order by x."legacy_document_id"), '')) from dpg_catalog."legacy_document" x where ("legacy_document_id") >= (24694) and ("legacy_document_id") <= (36390)) = 'e813bbce8ebfff2432d35bb00cfe90e4') end as ok
