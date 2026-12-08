select (select count(*) = 1 from dpg_control.target_contract) and current_setting('TimeZone') = 'UTC'
  and (select pg_database_size(current_database()) + 2342912 + 8388608 <= t.hard_database_ceiling_bytes from dpg_control.target_contract t limit 1)
  and exists (select 1 from pg_class where oid = 'dpg_catalog.relation'::regclass)
  and (select count(*) from dpg_catalog."relation" x where true) = 0
  and (select count(*) from dpg_catalog."legacy_link" x where true) = 0
  and (select count(*) from dpg_catalog."exception" x where true) = 0 as ok
