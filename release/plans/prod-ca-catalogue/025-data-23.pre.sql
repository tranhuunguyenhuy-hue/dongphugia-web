select (select count(*) = 1 from dpg_control.target_contract) and current_setting('TimeZone') = 'UTC'
  and (select pg_database_size(current_database()) + 2490368 + 8388608 <= t.hard_database_ceiling_bytes from dpg_control.target_contract t limit 1)
  and exists (select 1 from pg_class where oid = 'dpg_catalog.legacy_document'::regclass)
  and (select count(*) from dpg_catalog."legacy_document" x where ("legacy_document_id") >= (36391) and ("legacy_document_id") <= (41078)) = 0
  and (select count(*) from dpg_catalog."legacy_document" x where ("legacy_document_id") >= (41079) and ("legacy_document_id") <= (54080)) = 0 as ok
