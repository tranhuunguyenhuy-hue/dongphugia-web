with fn as (select p.oid, p.proname from pg_proc p where p.pronamespace = to_regnamespace('dpg_txn') and p.prokind = 'f'),
rel as (select c.oid from pg_class c where c.relnamespace = to_regnamespace('dpg_txn') and c.relkind in ('r', 'S', 'v', 'm', 'p', 'f'))
select has_schema_privilege('dpg_admin_api_test', 'dpg_txn', 'USAGE')
  and not has_schema_privilege('dpg_admin_api_test', 'dpg_txn', 'CREATE')
  and (select array_agg(proname::text order by proname) from fn where has_function_privilege('dpg_admin_api_test', oid, 'EXECUTE')) = array['admin_rfq_add_note','admin_rfq_get','admin_rfq_list','admin_rfq_set_status']::text[]
  and not exists (select 1 from rel where has_table_privilege('dpg_admin_api_test', rel.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))
  and not exists (select 1 from fn, aclexplode(coalesce((select proacl from pg_proc where oid = fn.oid), acldefault('f', (select proowner from pg_proc where oid = fn.oid)))) a where a.is_grantable) as ok
