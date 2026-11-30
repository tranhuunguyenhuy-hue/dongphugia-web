with s as (
  select 'extension' as section, e.extname::text as subject, e.extversion::text as detail from pg_extension e
  union all select 'setting', 'server_version_num', current_setting('server_version_num')
  union all select 'setting', 'wal_level', current_setting('wal_level')
  union all select 'setting', 'archive_mode', current_setting('archive_mode')
  union all select 'state', 'in_recovery', pg_is_in_recovery()::text
  union all select 'schema_present', n.nspname::text, 'true' from pg_namespace n where n.nspname in ('auth','storage','extensions','graphql','vault','realtime','dpg_app','dpg_commerce','dpg_control')
  union all select 'scope_count', n.nspname || ' kind=' || c.relkind::text, count(*)::text
    from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('dpg_app','dpg_commerce','dpg_control') and c.relkind in ('r','p','S') group by n.nspname, c.relkind
  union all select 'size', 'database_bytes', pg_database_size(current_database())::text)
select s.*, count(*) over () as total_rows
from s
order by s.section, s.subject
limit 81
