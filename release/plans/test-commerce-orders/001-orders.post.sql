-- Exact end state: two new tables with no grant and RLS on, five new/replaced functions with pinned search_path, EXECUTE only for dpg_txn_intake on the two customer functions
-- (plus the four earlier ones), nothing for PUBLIC/anon/authenticated, snapshot triggers in place, the ledger now accepts the order operation.
with fn as (select p.oid, p.proname, p.prosecdef, p.proconfig, p.proacl, p.proowner, p.prosrc from pg_proc p where p.pronamespace = to_regnamespace('dpg_txn') and p.prokind = 'f'),
     rel as (select c.oid, c.relname, c.relrowsecurity, c.relacl, c.relowner from pg_class c where c.relnamespace = to_regnamespace('dpg_txn') and c.relkind = 'r')
select to_regclass('dpg_txn.purchase') is not null and to_regclass('dpg_txn.purchase_line') is not null
  and (select bool_and(relrowsecurity) from rel where relname in ('purchase', 'purchase_line'))
  and not exists (select 1 from rel where relname in ('purchase', 'purchase_line') and relacl is not null and exists (select 1 from aclexplode(relacl) a where a.grantee <> rel.relowner))
  and not exists (select 1 from rel, pg_roles r where relname in ('purchase', 'purchase_line') and r.rolname in ('dpg_txn_intake', 'dpg_txn_staff', 'anon', 'authenticated', 'service_role', 'dpg_admin_api_test')
        and has_table_privilege(r.oid, rel.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))
  and (select count(*) = 3 from fn where proname in ('order_submit', 'order_read', 'order_view') and prosecdef = (proname <> 'order_view') and coalesce(proconfig, '{}'::text[]) @> array['search_path=pg_catalog, pg_temp'])
  and (select array_agg(proname::text order by proname) from fn where has_function_privilege('dpg_txn_intake', oid, 'EXECUTE'))
        = array['order_read', 'order_submit', 'rfq_read', 'rfq_submit', 'session_bootstrap', 'submissions_list']::text[]
  and not exists (select 1 from fn, aclexplode(coalesce(fn.proacl, acldefault('f', fn.proowner))) a where a.grantee = 0 or a.is_grantable)
  and not exists (select 1 from fn where proname in ('order_submit', 'order_read', 'order_view', 'submissions_list', 'trg_purchase_identity') and prosrc ~* '\mexecute\M')
  and (select count(*) = 2 from pg_trigger t where not t.tgisinternal and t.tgrelid in (to_regclass('dpg_txn.purchase'), to_regclass('dpg_txn.purchase_line')))
  and pg_get_constraintdef((select oid from pg_constraint where conrelid = 'dpg_txn.attempt'::regclass and conname = 'attempt_operation_check')) like '%order.submit%'
  and (select count(*) = 6 from fn where prosecdef and proname in ('session_bootstrap', 'rfq_submit', 'submissions_list', 'rfq_read', 'order_submit', 'order_read')) as ok
