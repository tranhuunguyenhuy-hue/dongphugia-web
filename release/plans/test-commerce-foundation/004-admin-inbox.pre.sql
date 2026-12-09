select to_regnamespace('dpg_txn') is not null
  and exists (select 1 from pg_roles where rolname = 'dpg_admin_api_test' and not rolsuper and not rolbypassrls)
  and not has_schema_privilege('dpg_admin_api_test', 'dpg_txn', 'USAGE') as ok
