-- Close the gate again: every customer function answers UNAVAILABLE with nothing read or written.
update dpg_txn.gate set mode = 'closed', changed_at = clock_timestamp() where singleton;
