-- Exact starting state: foundation and orders plans applied (purchase exists), none of this step's objects yet, the Admin API database role exists.
select to_regclass('dpg_txn.purchase') is not null and to_regclass('dpg_txn.rfq') is not null and to_regclass('dpg_txn.order_fee') is null and to_regclass('dpg_txn.quote_version') is null and to_regclass('dpg_txn.change_request') is null
  and exists (select 1 from pg_roles where rolname = 'dpg_admin_api_test') as ok
