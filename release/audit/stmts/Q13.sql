with agg as (
  select brand_id, is_active, count(*) as n, sum(pg_column_size(p.*)) as row_bytes, round(avg(pg_column_size(p.*))::numeric, 0) as avg_row_bytes
  from dpg_app.products p where brand_id in (1, 2) group by brand_id, is_active)
select a.*, count(*) over () as total_rows
from agg a
order by a.brand_id, a.is_active
limit 21
