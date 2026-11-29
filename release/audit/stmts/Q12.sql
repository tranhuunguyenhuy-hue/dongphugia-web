with refs as (
  select 'commerce_order_lines' as src, product_id from dpg_commerce.order_lines
  union all select 'commerce_quote_lines', product_id from dpg_commerce.quote_lines
  union all select 'legacy_order_items', product_id from dpg_app.order_items
  union all select 'legacy_quote_items', product_id from dpg_app.quote_items),
agg as (
  select r.src, p.brand_id, p.is_active,
         (p.stock_status is not distinct from 'discontinued' and p.price_state is not distinct from 'discontinued' and p.sale_status is not distinct from 'discontinued' and p.sellable_status is not distinct from 'not_sellable') as all_four_discontinued,
         count(distinct r.product_id) as distinct_products, count(*) as reference_rows
  from refs r left join dpg_app.products p on p.id = r.product_id
  group by r.src, p.brand_id, p.is_active, all_four_discontinued)
select a.*, count(*) over () as total_rows
from agg a
order by a.src, a.brand_id, a.is_active, a.all_four_discontinued
limit 61
