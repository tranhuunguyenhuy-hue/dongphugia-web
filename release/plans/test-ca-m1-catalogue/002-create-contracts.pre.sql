select (select count(*) = 1 from dpg_control.target_contract)
  and (case when to_regclass('dpg_release.step_ledger') is null then false else coalesce(((xpath('/row/c/text()', query_to_xml('select count(*) as c from dpg_release.step_ledger where plan_id = ''test-ca-m1-catalogue'' and step_id = ''create-catalogue'' and status = ''applied''', false, true, '')))[1]::text::bigint) = 1, false) end)
  and (select t.environment in ('preview_synthetic', 'ci_synthetic') and t.production_data_allowed is false and t.production_writes_allowed is false and t.hard_database_ceiling_bytes is not null and t.hard_database_ceiling_bytes > 0 from dpg_control.target_contract t limit 1)
  and (select count(*) = 13 from pg_class c where c.relnamespace = to_regnamespace('dpg_catalog') and c.relkind = 'r')
  and not exists (select 1 from pg_class c where c.relnamespace = to_regnamespace('dpg_catalog') and c.relkind in ('v', 'm', 'p', 'f'))
  and not exists (select 1 from pg_proc p where p.pronamespace = to_regnamespace('dpg_catalog'))
  and exists (select 1 from pg_roles r where r.rolname = 'dpg_catalog_ro') and exists (select 1 from pg_roles r where r.rolname = 'dpg_catalog_rw') as ok
