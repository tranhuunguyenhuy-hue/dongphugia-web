-- Exact starting state: the foundation plan is applied (tables, gate row, ledger operation list still RFQ-only) and no order object exists yet.
select to_regclass('dpg_txn.gate') is not null and to_regclass('dpg_txn.attempt') is not null and to_regprocedure('dpg_txn.rfq_submit(bytea,text,text,jsonb)') is not null
  and to_regprocedure('dpg_txn.submissions_list(bytea)') is not null and to_regclass('dpg_catalog.public_option') is not null
  and to_regprocedure('dpg_catalog.read_public_option_extras(bigint[])') is not null
  and to_regclass('dpg_txn.purchase') is null and to_regclass('dpg_txn.purchase_line') is null
  and to_regprocedure('dpg_txn.order_submit(bytea,text,text,jsonb)') is null and to_regprocedure('dpg_txn.order_read(bytea,text)') is null as ok
