with reader as (
  select oid, rolcanlogin, shobj_description(oid, 'pg_authid') as marker,
    rolbypassrls and not rolsuper and not rolcreaterole and not rolcreatedb
    and not rolreplication and not rolinherit and rolconnlimit = 2
    and not exists (select 1 from pg_auth_members where member = r.oid) as safe
  from pg_roles r where rolname = 'dpg_backup_reader'
)
select case when exists (
  select 1 from dpg_control.target_contract t
  where (to_jsonb(t)->>'project_name', to_jsonb(t)->>'environment') in (
    ('dongphugia-phase2-preview-290', 'preview_synthetic'), ('dpg-release-ci', 'ci_synthetic')
  )
    and to_jsonb(t)->>'production_data_allowed' = 'false'
    and to_jsonb(t)->>'production_writes_allowed' = 'false'
) then not exists (select 1 from reader)
  or exists (select 1 from reader where safe and not rolcanlogin and marker in (
    'R03 Catalogue backup TEST stand-in', 'dpg-backup-reader test stand-in (#597 R-B1); never on Production'
  ))
else exists (select 1 from reader where safe and rolcanlogin) end
and (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'dpg_catalog' and c.relkind in ('r', 'p')) = 29
and not coalesce(has_schema_privilege(to_regrole('dpg_backup_reader'), to_regnamespace('dpg_catalog'), 'USAGE, CREATE'), false)
and not exists (
  select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'dpg_catalog'
    and case
      when c.relkind = 'S' then has_sequence_privilege(to_regrole('dpg_backup_reader'), c.oid, 'SELECT, USAGE, UPDATE')
      when c.relkind in ('r', 'p', 'v', 'm', 'f') then
        has_any_column_privilege(to_regrole('dpg_backup_reader'), c.oid, 'SELECT, INSERT, UPDATE, REFERENCES')
        or has_table_privilege(to_regrole('dpg_backup_reader'), c.oid, 'DELETE, TRUNCATE, TRIGGER, MAINTAIN')
      else false
    end
) as ok
