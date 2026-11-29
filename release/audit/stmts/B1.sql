with s as (
  select 'role' as section, r.rolname::text as subject,
         concat_ws(' ', case when r.rolcanlogin then 'login' end, case when r.rolbypassrls then 'bypassrls' end, case when r.rolsuper then 'superuser' end,
                   case when r.rolinherit then 'inherit' end, case when r.rolreplication then 'replication' end, case when r.rolcreaterole then 'createrole' end,
                   case when r.rolcreatedb then 'createdb' end, 'connlimit=' || r.rolconnlimit::text, case when r.rolvaliduntil is not null then 'has_expiry' end) as detail
  from pg_roles r where r.rolname ~ '^(dpg_|authenticated$|anon$|service_role$|supabase_read_only_user$|authenticator$|postgres$)'
  union all
  select 'membership', pg_get_userbyid(m.member)::text,
         'member_of=' || pg_get_userbyid(m.roleid) || ' admin=' || m.admin_option::text || ' inherit=' || m.inherit_option::text || ' set=' || m.set_option::text || ' grantor=' || pg_get_userbyid(m.grantor)
  from pg_auth_members m
  where pg_get_userbyid(m.member) ~ '^(dpg_|authenticated$|anon$|service_role$|supabase_read_only_user$|authenticator$|postgres$)'
     or pg_get_userbyid(m.roleid) ~ '^(dpg_|authenticated$|anon$|service_role$|supabase_read_only_user$|authenticator$|postgres$)'
  union all
  -- role/database settings: KEY NAME and scope only, never the value; only reviewed names are listed, everything else is counted below
  select 'role_setting_key', case when d.setrole = 0 then 'ALL' else pg_get_userbyid(d.setrole) end,
         'key=' || split_part(c, '=', 1) || ' scope=' || case when d.setdatabase = 0 then 'global' else 'per-database' end
  from pg_db_role_setting d cross join lateral unnest(d.setconfig) c
  where (d.setrole = 0 or pg_get_userbyid(d.setrole) ~ '^(dpg_|authenticated$|anon$|service_role$|supabase_read_only_user$|authenticator$|postgres$)')
    and (split_part(c, '=', 1) in ('application_name','default_transaction_read_only','idle_in_transaction_session_timeout','lock_timeout','row_security','search_path','statement_timeout','role') or split_part(c, '=', 1) like 'pgrst.%')
  union all
  select 'role_setting_unreviewed_key_count', 'count', count(*)::text
  from pg_db_role_setting d cross join lateral unnest(d.setconfig) c
  where (d.setrole = 0 or pg_get_userbyid(d.setrole) ~ '^(dpg_|authenticated$|anon$|service_role$|supabase_read_only_user$|authenticator$|postgres$)')
    and not (split_part(c, '=', 1) in ('application_name','default_transaction_read_only','idle_in_transaction_session_timeout','lock_timeout','row_security','search_path','statement_timeout','role') or split_part(c, '=', 1) like 'pgrst.%')
  union all
  select 'default_acl', pg_get_userbyid(a.defaclrole)::text, concat_ws(' ', 'objtype=' || a.defaclobjtype::text, 'schema=' || coalesce(a.defaclnamespace::regnamespace::text, '*'), a.defaclacl::text)
  from pg_default_acl a
  union all
  select 'schema_acl', n.nspname::text, coalesce(n.nspacl::text, 'default')
  from pg_namespace n where n.nspname in ('dpg_app','dpg_commerce','dpg_control') or n.nspname = 'public')
select s.*, count(*) over () as total_rows
from s
order by s.section, s.subject, s.detail
limit 201
