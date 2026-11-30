with t(schema_name, table_name, domain) as (values
  ('auth','users','auth'), ('auth','identities','auth'), ('auth','sessions','auth'),
  ('storage','buckets','storage'), ('storage','objects','storage'),
  ('dpg_commerce','orders','dormant_commerce'), ('dpg_commerce','order_lines','dormant_commerce'), ('dpg_commerce','quotes','dormant_commerce'),
  ('dpg_commerce','quote_lines','dormant_commerce'), ('dpg_commerce','events','dormant_commerce'),
  ('dpg_app','orders','legacy_commerce'), ('dpg_app','order_items','legacy_commerce'), ('dpg_app','quote_requests','legacy_commerce'), ('dpg_app','quote_items','legacy_commerce')),
y as (
  select t.*, (select c.oid from pg_class c join pg_namespace n on n.oid = c.relnamespace
               where n.nspname = t.schema_name and c.relname = t.table_name and c.relkind in ('r','p')) as rel from t),
z as (
  select y.*, (y.rel is not null and has_schema_privilege(current_user, y.schema_name, 'USAGE')
               and has_table_privilege(current_user, y.rel, 'SELECT')) as eligible from y)
select z.schema_name, z.table_name, z.domain, (z.rel is not null) as table_exists, z.eligible,
       case when z.eligible then ((xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', z.schema_name, z.table_name), false, true, '')))[1]::text)::bigint end as row_count,
       case when z.eligible and z.schema_name = 'storage' and z.table_name = 'objects'
            then ((xpath('/row/b/text()', query_to_xml('select coalesce(sum((metadata->>''size'')::bigint), 0) as b from storage.objects', false, true, '')))[1]::text)::bigint end as total_bytes,
       count(*) over () as total_rows
from z
order by z.schema_name, z.table_name
limit 41
