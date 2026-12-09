-- Exact end state: still no privilege flag / INHERIT, exactly one membership (dpg_txn_intake: SET only, no INHERIT, no ADMIN), and no reach into the legacy world or any other dpg_txn role.
select (select count(*) = 1 from pg_roles r where r.rolname = 'dpg_order_intake_login' and r.rolcanlogin and not r.rolsuper and not r.rolcreaterole and not r.rolcreatedb and not r.rolreplication and not r.rolbypassrls and not r.rolinherit)
  and (select array_agg(r.rolname::text order by r.rolname) from pg_auth_members m join pg_roles r on r.oid = m.roleid where m.member = to_regrole('dpg_order_intake_login')) = array['dpg_txn_intake']::text[]
  and (select count(*) = 1 and bool_and(m.set_option and not m.inherit_option and not m.admin_option) from pg_auth_members m where m.member = to_regrole('dpg_order_intake_login'))
  and not exists (select 1 from pg_auth_members m where m.roleid = to_regrole('dpg_order_intake_login'))
  and not pg_has_role('dpg_order_intake_login', 'dpg_commerce_intake', 'USAGE') and not pg_has_role('dpg_order_intake_login', 'dpg_order_intake', 'USAGE')
  and not pg_has_role('dpg_order_intake_login', 'dpg_txn_intake', 'USAGE') and pg_has_role('dpg_order_intake_login', 'dpg_txn_intake', 'SET')
  and not pg_has_role('dpg_order_intake_login', 'dpg_txn_staff', 'MEMBER')
  and not has_schema_privilege('dpg_order_intake_login', 'dpg_txn', 'USAGE')
  and not exists (select 1 from pg_proc p where p.pronamespace = to_regnamespace('dpg_txn') and has_function_privilege('dpg_order_intake_login', p.oid, 'EXECUTE'))
  and not exists (select 1 from pg_class c where c.relnamespace = to_regnamespace('dpg_txn') and c.relkind in ('r', 'S', 'v', 'm', 'p', 'f') and has_table_privilege('dpg_order_intake_login', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) as ok
