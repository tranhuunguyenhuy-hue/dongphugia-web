select to_regprocedure('dpg_txn.environment()') is not null
  and exists (select 1 from pg_constraint where conrelid = to_regclass('dpg_txn.purchase_line')
    and conname = 'purchase_line_unit_voucher_in_bounds' and convalidated)
  and exists (select 1 from dpg_txn.gate where singleton and mode =
    case when dpg_txn.environment() = 'production' then 'closed' else 'v2' end) as ok
