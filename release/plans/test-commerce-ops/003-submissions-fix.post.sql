-- Monotonic: the list is definer, pinned, filters the submission attempts, is still EXECUTE for dpg_txn_intake only, and contains no dynamic SQL.
select p.prosecdef and coalesce(p.proconfig, '{}'::text[]) @> array['search_path=pg_catalog, pg_temp'] and p.prosrc ~ 'rfq\.submit' and p.prosrc ~ 'order\.submit' and p.prosrc !~* '\mexecute\M'
  and has_function_privilege('dpg_txn_intake', p.oid, 'EXECUTE') and not has_function_privilege('public', p.oid, 'EXECUTE') as ok
  from pg_proc p where p.oid = to_regprocedure('dpg_txn.submissions_list(bytea)')
