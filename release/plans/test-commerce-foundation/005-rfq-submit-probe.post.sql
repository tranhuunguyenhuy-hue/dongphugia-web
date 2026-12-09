select to_regprocedure('dpg_txn.rfq_submit(bytea,text,text,jsonb)') is not null
  and (select p.prosrc ~ 'ids bigint\[\]' and p.prosrc ~ 'any \(ids\)' and p.prosecdef and p.proconfig @> array['search_path=pg_catalog, pg_temp'] and p.prokind = 'f' and not p.proretset
        and pg_get_userbyid(p.proowner) = (select pg_get_userbyid(proowner) from pg_proc where oid = to_regprocedure('dpg_txn.session_bootstrap(bytea)'))
        and has_function_privilege('dpg_txn_intake', p.oid, 'EXECUTE') and not has_function_privilege('dpg_txn_staff', p.oid, 'EXECUTE')
        and not exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0 or a.is_grantable)
     from pg_proc p where p.oid = to_regprocedure('dpg_txn.rfq_submit(bytea,text,text,jsonb)')) as ok
