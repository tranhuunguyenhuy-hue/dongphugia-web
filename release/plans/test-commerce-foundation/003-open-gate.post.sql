select (select count(*) = 1 and bool_and(mode = 'v2') from dpg_txn.gate) as ok
