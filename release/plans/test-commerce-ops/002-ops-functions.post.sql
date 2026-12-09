-- Monotonic end state (nothing here asserts an exact global set, so later plans cannot make this step drift):
-- the new customer functions are definer, pinned, EXECUTE for dpg_txn_intake only; the admin_* functions are definer, pinned, EXECUTE for the Admin API role only; nothing for PUBLIC/anon/authenticated;
-- neither role holds any table privilege on the new tables; no function of this step contains dynamic SQL.
with fn as (select p.oid, p.proname, p.prosecdef, p.proconfig, p.proacl, p.proowner, p.prosrc from pg_proc p where p.pronamespace = to_regnamespace('dpg_txn') and p.prokind = 'f'),
     cust as (select unnest(array['quote_decide', 'order_for_rfq', 'rfq_adjust', 'order_change_request', 'order_change_decision']) n),
     adm as (select unnest(array['admin_order_list', 'admin_order_get', 'admin_order_set_status', 'admin_order_add_note', 'admin_order_record_details', 'admin_order_confirm_fees', 'admin_order_issue_instruction',
       'admin_order_record_payment', 'admin_order_record_fulfilment', 'admin_rfq_issue_version', 'admin_rfq_withdraw_version', 'admin_rfq_external_acceptance', 'admin_event_append', 'admin_change_resolve']) n)
select (select count(*) = 5 from fn where proname in (select n from cust) and prosecdef and coalesce(proconfig, '{}'::text[]) @> array['search_path=pg_catalog, pg_temp'] and has_function_privilege('dpg_txn_intake', oid, 'EXECUTE') and not has_function_privilege('dpg_admin_api_test', oid, 'EXECUTE'))
  and (select count(*) = 14 from fn where proname in (select n from adm) and prosecdef and coalesce(proconfig, '{}'::text[]) @> array['search_path=pg_catalog, pg_temp'] and has_function_privilege('dpg_admin_api_test', oid, 'EXECUTE') and not has_function_privilege('dpg_txn_intake', oid, 'EXECUTE'))
  and not exists (select 1 from fn, aclexplode(coalesce(fn.proacl, acldefault('f', fn.proowner))) a where a.grantee = 0 or a.is_grantable)
  and not exists (select 1 from fn where proname in (select n from cust union select n from adm union select 'ledger_begin' union select 'convert_quote' union select 'order_view' union select 'rfq_view') and prosrc ~* '\mexecute\M')
  and not exists (select 1 from pg_class c, pg_roles r where c.relnamespace = to_regnamespace('dpg_txn') and c.relname in ('order_fee', 'payment_instruction', 'payment_record', 'fulfilment_event', 'quote_version', 'quote_version_line', 'quote_acceptance', 'change_request', 'order_revision')
        and r.rolname in ('dpg_txn_intake', 'dpg_txn_staff', 'dpg_admin_api_test', 'anon', 'authenticated', 'service_role') and has_table_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))
  and exists (select 1 from fn where proname = 'quote_decide') as ok
