select to_regclass('dpg_txn.gate') is not null and (select count(*) = 1 and bool_and(mode in ('closed', 'v2')) from dpg_txn.gate) as ok
