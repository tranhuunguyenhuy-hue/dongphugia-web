select exists (
  select 1 from pg_roles r
  where rolname = 'dpg_backup_reader'
    and rolcanlogin and rolbypassrls and not rolsuper and not rolcreaterole
    and not rolcreatedb and not rolreplication and not rolinherit and rolconnlimit = 2
    and not exists (select 1 from pg_auth_members where member = r.oid)
)
and (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'dpg_catalog' and c.relkind in ('r', 'p')) = 29
and not has_schema_privilege('dpg_backup_reader', 'dpg_catalog', 'USAGE, CREATE')
and not exists (
  select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'dpg_catalog'
    and case
      when c.relkind = 'S' then has_sequence_privilege('dpg_backup_reader', c.oid, 'SELECT, USAGE, UPDATE')
      when c.relkind in ('r', 'p', 'v', 'm', 'f') then
        has_any_column_privilege('dpg_backup_reader', c.oid, 'SELECT, INSERT, UPDATE, REFERENCES')
        or has_table_privilege('dpg_backup_reader', c.oid, 'DELETE, TRUNCATE, TRIGGER, MAINTAIN')
      else false
    end
) as ok
