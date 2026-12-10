select exists (
    select 1 from pg_proc where oid = to_regprocedure('dpg_txn.environment()')
      and prosrc like (case when to_regrole('dpg_admin_api') is not null then '%production%' else '%test%' end)
  )
  and exists (
    select 1 from pg_proc p cross join pg_roles r where p.oid = to_regprocedure('dpg_txn.admin_environment()')
      and r.rolname = case when to_regrole('dpg_admin_api') is not null then 'dpg_admin_api' else 'dpg_admin_api_test' end
      and p.prosecdef and has_function_privilege(r.oid,p.oid,'EXECUTE')
      and not has_function_privilege(to_regrole('dpg_txn_intake'),p.oid,'EXECUTE')
  )
  and to_regprocedure('dpg_txn.admin_order_record_payment(text,text,bigint,text,integer,text,uuid,timestamptz)') is not null
  and exists (select 1 from pg_constraint where conrelid = to_regclass('dpg_txn.payment_instruction') and conname = 'payment_instruction_terms_check' and convalidated) as ok
