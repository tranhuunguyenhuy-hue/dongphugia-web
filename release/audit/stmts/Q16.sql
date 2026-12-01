with flags as (
  select p.brand_id, p.is_active,
    exists (select 1 from dpg_app.product_source_mappings m where m.product_id=p.id) as has_mapping,
    (p.hita_product_id is not null) as has_hita_id
  from dpg_app.products p where p.brand_id in (1,2)
), agg as (
  select brand_id,is_active,has_mapping,has_hita_id,count(*) as n
  from flags group by brand_id,is_active,has_mapping,has_hita_id
)
select a.*, sum(n) over (partition by brand_id) as brand_total,
  sum(n) filter (where has_mapping) over (partition by brand_id) as mapped_total,
  sum(n) filter (where not has_mapping) over (partition by brand_id) as unmapped_total,
  count(*) over () as total_rows
from agg a order by brand_id,is_active,has_mapping,has_hita_id limit 61
