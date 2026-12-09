-- test-commerce-foundation step 1 postcheck: read-only. Holds before AND after the later steps (gate closed or v2; the Admin API role added by step admin-inbox is the only extra schema grantee). Structure, closed gate, tables without any grant, EXECUTE-only functions with a pinned search_path, nothing for PUBLIC/anon/authenticated.
with
rel as (select c.oid, c.relname, c.relkind, c.relrowsecurity, c.relacl, c.relowner from pg_class c where c.relnamespace = to_regnamespace('dpg_txn') and c.relkind in ('r', 'S', 'v', 'm', 'p', 'f')),
fn as (select p.oid, p.proname, p.prosecdef, p.proconfig, p.proacl, p.proowner, p.prosrc from pg_proc p where p.pronamespace = to_regnamespace('dpg_txn') and p.prokind = 'f'),
named as (select r.oid, r.rolname from pg_roles r where r.rolname in ('anon', 'authenticated', 'service_role', 'dpg_txn_intake', 'dpg_txn_staff'))
select
  (select array_agg(relname::text order by relname) from rel where relkind = 'r') = array['access_grant','attempt','event','gate','principal','rate_bucket','rfq','rfq_line']::text[]
  and not exists (select 1 from rel where relkind = 'r' and not relrowsecurity)
  -- the gate row exists (closed, or opened by the later open-gate step); read through a guarded dynamic query so a plan check on a database WITHOUT the schema answers false, never an error
  and case when to_regclass('dpg_txn.gate') is null then false
       else coalesce((xpath('/row/ok/text()', query_to_xml('select (count(*) = 1 and bool_and(mode in (''closed'', ''v2''))) as ok from dpg_txn.gate', false, true, '')))[1]::text = 'true', false) end
  -- no table or sequence privilege for anybody but the owner
  and not exists (select 1 from rel where relacl is not null and exists (select 1 from aclexplode(relacl) a where a.grantee <> rel.relowner))
  and not exists (select 1 from rel, named n where has_table_privilege(n.oid, rel.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))
  -- functions: EXECUTE only for the two role groups, never PUBLIC, no dynamic SQL
  and not exists (select 1 from fn, aclexplode(coalesce(fn.proacl, acldefault('f', fn.proowner))) a where a.grantee = 0 or a.is_grantable)
  and (select array_agg(proname::text order by proname) from fn where has_function_privilege('dpg_txn_intake', oid, 'EXECUTE')) = array['rfq_read','rfq_submit','session_bootstrap','submissions_list']::text[]
  and (select array_agg(proname::text order by proname) from fn where has_function_privilege('dpg_txn_staff', oid, 'EXECUTE')) = array['admin_rfq_add_note','admin_rfq_get','admin_rfq_list','admin_rfq_set_status']::text[]
  and not exists (select 1 from fn where prosecdef and not coalesce(proconfig, '{}'::text[]) @> array['search_path=pg_catalog, pg_temp'])
  and (select count(*) from fn where prosecdef) = 8
  and not exists (select 1 from fn where prosrc ~* '\mexecute\M' and proname <> 'trg_immutable')
  -- schema: USAGE for the two roles only
  and (select count(*) = 2 from pg_namespace n, aclexplode(n.nspacl) a, pg_roles r where n.nspname = 'dpg_txn' and a.privilege_type = 'USAGE' and a.grantee = r.oid and r.rolname in ('dpg_txn_intake', 'dpg_txn_staff'))
  and not exists (select 1 from pg_namespace n, aclexplode(n.nspacl) a where n.nspname = 'dpg_txn' and a.grantee <> n.nspowner and a.grantee not in (select oid from named where rolname like 'dpg\_txn\_%') and a.grantee <> coalesce(to_regrole('dpg_admin_api_test')::oid, 0::oid))
  and not exists (select 1 from pg_namespace n, named where n.nspname = 'dpg_txn' and named.rolname in ('anon', 'authenticated', 'service_role') and has_schema_privilege(named.oid, n.oid, 'USAGE'))
  -- the two roles are NOLOGIN, powerless and hold no other schema
  and (select count(*) = 2 from pg_roles where rolname in ('dpg_txn_intake', 'dpg_txn_staff') and not rolcanlogin and not rolsuper and not rolcreaterole and not rolcreatedb and not rolbypassrls and not rolinherit)
  and not exists (select 1 from named, pg_namespace n where named.rolname like 'dpg\_txn\_%' and n.nspname like 'dpg\_%' and n.nspname <> 'dpg_txn' and has_schema_privilege(named.oid, n.oid, 'USAGE,CREATE')) as ok
