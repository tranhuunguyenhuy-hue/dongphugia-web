select to_regclass('dpg_txn.purchase') is not null
  and to_regclass('dpg_txn.change_request') is not null
  and to_regprocedure('dpg_txn.rfq_submit(bytea,text,text,jsonb)') is not null
  and to_regprocedure('dpg_txn.order_submit(bytea,text,text,jsonb)') is not null
  and to_regprocedure('dpg_txn.admin_change_resolve(text,text,text,text,jsonb,integer,text)') is not null
  and (select count(*) = 1 and bool_and(r.rolname = 'dpg_txn_intake' and m.set_option and not (m.inherit_option or m.admin_option))
      from pg_auth_members m join pg_roles r on r.oid = m.roleid where m.member = to_regrole('dpg_order_intake_login'))
  and exists (select 1 from pg_roles where rolname = 'dpg_txn_intake' and not (rolcanlogin or rolinherit or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication))
  and not exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace cross join pg_roles r
    where n.nspname = 'dpg_txn' and c.relkind in ('r','p') and r.rolname in ('dpg_txn_intake','dpg_admin_api','dpg_admin_api_test')
      and (not c.relrowsecurity or has_table_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES')
        or has_any_column_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))
  )
  and not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    cross join lateral aclexplode(coalesce(p.proacl, acldefault('f',p.proowner))) a
    where n.nspname = 'dpg_txn' and a.grantee = 0 and a.privilege_type = 'EXECUTE'
  ) as ok
