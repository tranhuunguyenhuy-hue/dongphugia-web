select exists (select 1 from pg_constraint where conrelid = to_regclass('dpg_txn.purchase_line')
    and conname = 'purchase_line_unit_voucher_in_bounds' and convalidated
    and pg_get_constraintdef(oid) = 'CHECK (((unit_voucher_vnd >= 0) AND (unit_voucher_vnd <= unit_vnd)))')
  and not exists (select 1 from pg_constraint where conrelid = to_regclass('dpg_txn.purchase_line')
    and conname = 'purchase_line_check1')
  and exists (select 1 from pg_proc where oid = to_regprocedure('dpg_txn.order_submit(bytea,text,text,jsonb)')
    and strpos(prosrc,'v.amount <= b.price') > 0) as ok
