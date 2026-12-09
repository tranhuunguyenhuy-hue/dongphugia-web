-- Exact starting state: the ops functions are applied and the list still joins every attempt (no operation filter).
select to_regprocedure('dpg_txn.quote_decide(bytea,text,text,integer,boolean)') is not null
  and to_regprocedure('dpg_txn.submissions_list(bytea)') is not null
  and (select prosrc !~ 'rfq\.submit' from pg_proc where oid = to_regprocedure('dpg_txn.submissions_list(bytea)')) as ok
