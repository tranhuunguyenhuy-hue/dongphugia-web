select a.attnum, a.attname, format_type(a.atttypid, a.atttypmod) as data_type, a.attnotnull, a.atthasdef,
       (select string_agg(r.rolname, ',' order by r.rolname) from pg_roles r where r.rolname ~ '^(dpg_|authenticated$|anon$|service_role$)' and has_column_privilege(r.oid, a.attrelid, a.attnum, 'SELECT')) as roles_select,
       (select string_agg(r.rolname, ',' order by r.rolname) from pg_roles r where r.rolname ~ '^(dpg_|authenticated$|anon$|service_role$)' and has_column_privilege(r.oid, a.attrelid, a.attnum, 'INSERT')) as roles_insert,
       (select string_agg(r.rolname, ',' order by r.rolname) from pg_roles r where r.rolname ~ '^(dpg_|authenticated$|anon$|service_role$)' and has_column_privilege(r.oid, a.attrelid, a.attnum, 'UPDATE')) as roles_update,
       count(*) over () as total_rows
from pg_attribute a
where a.attrelid = 'dpg_app.products'::regclass and a.attnum > 0 and not a.attisdropped
order by a.attnum
limit 121
