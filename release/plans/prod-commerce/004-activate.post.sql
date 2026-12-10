select exists (select 1 from dpg_txn.gate where singleton and mode = 'v2') as ok
