select to_regprocedure('dpg_txn.rfq_submit(bytea,text,text,jsonb)') is not null
  and (select p.prosrc !~ 'ids bigint\[\]' from pg_proc p where p.oid = to_regprocedure('dpg_txn.rfq_submit(bytea,text,text,jsonb)')) as ok
