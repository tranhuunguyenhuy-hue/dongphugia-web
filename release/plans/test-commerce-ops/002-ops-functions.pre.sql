-- Exact starting state: the schema step is applied, no function of this step exists yet, the Admin API database role exists.
select to_regclass('dpg_txn.quote_version') is not null and to_regclass('dpg_txn.change_request') is not null
  and to_regprocedure('dpg_txn.quote_decide(bytea,text,text,integer,boolean)') is null and to_regprocedure('dpg_txn.admin_order_confirm_fees(text,bigint,integer,text)') is null
  and exists (select 1 from pg_roles where rolname = 'dpg_admin_api_test') as ok
