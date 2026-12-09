-- Exact starting state of the existing TEST-only login (transport only): no privilege flag, no INHERIT, and exactly the two SET-only legacy memberships granted by the migration role.
-- Anything else (drift, an extra membership, an already-adapted login) answers false and blocks the step.
select to_regrole('dpg_txn_intake') is not null
  and (select count(*) = 1 from pg_roles r where r.rolname = 'dpg_order_intake_login' and r.rolcanlogin and not r.rolsuper and not r.rolcreaterole and not r.rolcreatedb and not r.rolreplication and not r.rolbypassrls and not r.rolinherit)
  and (select array_agg(r.rolname::text order by r.rolname) from pg_auth_members m join pg_roles r on r.oid = m.roleid where m.member = to_regrole('dpg_order_intake_login')) = array['dpg_commerce_intake', 'dpg_order_intake']::text[]
  and not exists (select 1 from pg_auth_members m where m.member = to_regrole('dpg_order_intake_login') and (not m.set_option or m.inherit_option or m.admin_option))
  and not exists (select 1 from pg_auth_members m where m.roleid = to_regrole('dpg_order_intake_login')) as ok
