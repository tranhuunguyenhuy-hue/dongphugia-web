select exists (select 1 from pg_constraint where conrelid = to_regclass('dpg_txn.purchase_line')
    and conname = 'purchase_line_check1' and convalidated
    and pg_get_constraintdef(oid) = 'CHECK (((unit_voucher_vnd >= 0) AND (unit_voucher_vnd < unit_vnd)))')
  and not exists (select 1 from pg_constraint where conrelid = to_regclass('dpg_txn.purchase_line')
    and conname = 'purchase_line_unit_voucher_in_bounds') as ok
