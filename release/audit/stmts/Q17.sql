with rows0 as (
  select p.id, p.brand_id, p.is_active, p.category_id,
    case when c.id is null then 'MISSING'
         when c.slug in ('thiet-bi-ve-sinh','thiet-bi-bep','gach-op-lat','vat-lieu-nuoc') then c.slug
         else 'OTHER' end as sector,
    (p.stock_status is not distinct from 'discontinued') as s1,
    (p.price_state is not distinct from 'discontinued') as s2,
    (p.sale_status is not distinct from 'discontinued') as s3,
    (p.sellable_status is not distinct from 'not_sellable') as s4,
    (p.stock_status is null or p.price_state is null or p.sale_status is null or p.sellable_status is null) as null_involved,
    case when p.canonical_price_status is null then 'NULL'
         when p.canonical_price_status in ('PRICE_VERIFIED','CONTACT_VERIFIED','UNRESOLVED','NOT_FOUND','DISCONTINUED','REVERIFY_REQUIRED')
         then p.canonical_price_status else 'OTHER' end as canonical_status,
    exists (select 1 from dpg_app.product_source_mappings m where m.product_id=p.id) as has_mapping,
    (p.hita_product_id is not null) as has_hita_id
  from dpg_app.products p
  left join dpg_app.categories c on c.id=p.category_id
  where p.brand_id in (1,2)
), typed as (
  select rows0.*,
    case when s1 and s2 and s3 and s4 then
           case when canonical_status in ('NULL','DISCONTINUED') then 'A' else 'B' end
         when canonical_status='DISCONTINUED' and not (s1 or s2 or s3 or s4) then 'C'
         when s1 and not (s2 or s3 or s4) then 'D'
         else '-' end as tier_nullsafe
  from rows0
)
select typed.*, count(*) over () as total_rows,
       count(*) over (partition by id) as id_occurrences
from typed
order by id
limit 7001
