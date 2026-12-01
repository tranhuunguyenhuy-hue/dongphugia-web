with shapes(grantor, admin_option, inherit_option, set_option) as (values ('supabase_admin', true, false, false), ('postgres', false, true, true), ('postgres', false, false, false)),
edge as (
  select pg_get_userbyid(m.roleid) as role_name, pg_get_userbyid(m.grantor) as grantor, m.admin_option, m.inherit_option, m.set_option
  from pg_auth_members m where pg_get_userbyid(m.member) = 'postgres' and pg_get_userbyid(m.roleid) ~ '^dpg_'),
s as (
  select 'schema_owner' as section, n.nspname::text as subject, pg_get_userbyid(n.nspowner)::text as detail from pg_namespace n where n.nspname in ('dpg_app','dpg_commerce','dpg_control')
  union all
  select 'relation_owner', n.nspname::text, pg_get_userbyid(c.relowner) || ' kind=' || c.relkind::text || ' n=' || count(*)::text
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('dpg_app','dpg_commerce','dpg_control') and c.relkind in ('r','p','S') group by n.nspname, c.relowner, c.relkind
  union all
  select 'postgres_edge_shape', 'postgres', 'grantor=' || e.grantor || ' admin=' || e.admin_option::text || ' inherit=' || e.inherit_option::text || ' set=' || e.set_option::text
         || ' reviewed=' || exists (select 1 from shapes sh where sh.grantor = e.grantor and sh.admin_option = e.admin_option and sh.inherit_option = e.inherit_option and sh.set_option = e.set_option)::text
         || ' n=' || count(*)::text
  from edge e group by e.grantor, e.admin_option, e.inherit_option, e.set_option
  union all
  select 'postgres_edge_summary', 'postgres', 'roles=' || count(distinct e.role_name)::text || ' grantor_rows=' || count(*)::text
         || ' unreviewed_rows=' || count(*) filter (where not exists (select 1 from shapes sh where sh.grantor = e.grantor and sh.admin_option = e.admin_option and sh.inherit_option = e.inherit_option and sh.set_option = e.set_option))::text
  from edge e
  union all
  select 'dpg_membership', pg_get_userbyid(m.member)::text, 'member_of=' || pg_get_userbyid(m.roleid) || ' admin=' || m.admin_option::text || ' inherit=' || m.inherit_option::text || ' set=' || m.set_option::text
  from pg_auth_members m where pg_get_userbyid(m.member) ~ '^dpg_' and pg_get_userbyid(m.member) <> 'postgres')
select s.*, count(*) over () as total_rows
from s
order by s.section, s.subject, s.detail
limit 121
