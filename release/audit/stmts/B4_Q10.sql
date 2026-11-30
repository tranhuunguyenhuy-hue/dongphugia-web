with s as (
  select 'table' as kind, n.nspname::text as schema_name, c.relname::text as name, c.reltuples::bigint as est_rows,
         coalesce(st.n_live_tup, 0) as live_tup, coalesce(st.n_dead_tup, 0) as dead_tup,
         pg_relation_size(c.oid) as heap_bytes, pg_indexes_size(c.oid) as index_bytes,
         coalesce(pg_total_relation_size(c.reltoastrelid), 0) as toast_bytes, pg_total_relation_size(c.oid) as total_bytes
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  left join pg_stat_user_tables st on st.relid = c.oid
  where n.nspname in ('dpg_app','dpg_commerce','dpg_control') and c.relkind = 'r'
  union all
  select 'database', '-', current_database()::text, 0, 0, 0, 0, 0, 0, pg_database_size(current_database())
  union all
  select 'wal_counters', '-', 'wal_bytes_since_reset', 0, 0, 0, 0, 0, 0, w.wal_bytes::bigint from pg_stat_wal w)
select s.*, count(*) over () as total_rows
from s
order by s.total_bytes desc, s.schema_name, s.name
limit 151
