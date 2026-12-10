-- The M6 activation lane requires a fresh, exact-head scope-v3 backup including its successful restore and reader proof.
-- TEST has an accepted open gate already and this step only attests that state. No data copies or credential changes.
update dpg_txn.gate set mode = 'v2', changed_at = clock_timestamp()
where singleton and mode = 'closed' and dpg_txn.environment() = 'production';
