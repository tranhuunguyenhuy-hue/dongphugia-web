select coalesce(has_schema_privilege(to_regrole('dpg_backup_reader'), to_regnamespace('dpg_catalog'), 'USAGE'), false)
and not has_schema_privilege(to_regrole('dpg_backup_reader'), to_regnamespace('dpg_catalog'), 'CREATE, USAGE WITH GRANT OPTION')
and (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'dpg_catalog' and c.relkind in ('r', 'p')) = 29
and not exists (
  select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'dpg_catalog'
    and case
      when c.relkind = 'S' then
        not has_sequence_privilege(to_regrole('dpg_backup_reader'), c.oid, 'SELECT')
        or has_sequence_privilege(to_regrole('dpg_backup_reader'), c.oid, 'USAGE, UPDATE, SELECT WITH GRANT OPTION')
      when c.relkind in ('r', 'p', 'v', 'm', 'f') then
        not has_table_privilege(to_regrole('dpg_backup_reader'), c.oid, 'SELECT')
        or has_table_privilege(to_regrole('dpg_backup_reader'), c.oid, 'DELETE, TRUNCATE, TRIGGER, MAINTAIN')
        or has_any_column_privilege(to_regrole('dpg_backup_reader'), c.oid, 'INSERT, UPDATE, REFERENCES, SELECT WITH GRANT OPTION')
      else false
    end
)
and not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'dpg_catalog' and p.prosecdef
    and has_function_privilege(to_regrole('dpg_backup_reader'), p.oid, 'EXECUTE')
) as ok
