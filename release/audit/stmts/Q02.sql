with roles as (
  select r.oid, r.rolname, r.rolcanlogin, r.rolbypassrls, r.rolsuper from pg_roles r where r.rolname ~ '^(dpg_|authenticated$|anon$|service_role$|supabase_read_only_user$|authenticator$|postgres$)'),
rels as (
  select c.oid, n.nspname, c.relname, c.relowner from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('dpg_app','dpg_commerce','dpg_control') and c.relkind in ('r','p')),
agg as (
  select r.rolname, r.rolcanlogin, r.rolbypassrls, r.rolsuper, x.nspname as schema_name,
         count(*) filter (where has_any_column_privilege(r.oid, x.oid, 'SELECT')) as t_select,
         count(*) filter (where has_any_column_privilege(r.oid, x.oid, 'INSERT')) as t_insert,
         count(*) filter (where has_any_column_privilege(r.oid, x.oid, 'UPDATE')) as t_update,
         count(*) filter (where has_table_privilege(r.oid, x.oid, 'DELETE')) as t_delete,
         count(*) filter (where has_table_privilege(r.oid, x.oid, 'TRUNCATE')) as t_truncate,
         count(*) filter (where x.relowner = r.oid) as owned_tables,
         coalesce(bool_or(x.nspname = 'dpg_app' and x.relname = 'products' and has_table_privilege(r.oid, x.oid, 'DELETE')), false) as can_delete_products
  from roles r cross join rels x
  group by r.rolname, r.rolcanlogin, r.rolbypassrls, r.rolsuper, x.nspname)
select a.*, count(*) over () as total_rows
from agg a
order by a.rolname, a.schema_name
limit 201
