-- test-commerce-foundation step 2 (TEST only): open the transaction gate so the fenced customer functions serve (mode 'v2'). Production never runs this plan.
update dpg_txn.gate set mode = 'v2', changed_at = clock_timestamp() where singleton;
