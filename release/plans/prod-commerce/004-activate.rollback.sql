-- Close intake and staff access without deleting or rewriting any transaction records.
update dpg_txn.gate set mode = 'closed', changed_at = clock_timestamp()
where singleton and mode = 'v2' and dpg_txn.environment() = 'production';
