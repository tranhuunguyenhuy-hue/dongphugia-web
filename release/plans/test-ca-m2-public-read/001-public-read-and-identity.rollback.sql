-- Restores the M1 public read contract exactly (three views, their grants) and drops the unique option code. Nothing else changes; never DROP SCHEMA CASCADE.
do $rb$
begin
  if to_regclass('dpg_catalog.sku_brand_market_code_uq') is null then raise exception 'M2_PUBLIC_READ_ROLLBACK_NOTHING_TO_REMOVE'; end if;
end
$rb$;
drop view dpg_catalog.public_code_lookup;
drop view dpg_catalog.public_card;
drop view dpg_catalog.public_option;
create view dpg_catalog.public_option with (security_barrier = true) as
select e.sku_id, e.product_id, e.brand, e.market, e.mfr_code, e.option_label, e.is_option, e.product_key, e.type48,
       coalesce(p.display_name, p.official_title) as name, p.official_title,
       pr.price, pr.list_price, pr.sale_price, pr.basis as price_basis, (pr.sku_id is not null) as priced,
       e.can_buy, e.can_quote, e.can_index, e.via_exception, img.url as image_url
from dpg_catalog.sku_eligibility e
join dpg_catalog.product p on p.id = e.product_id
left join dpg_catalog.price pr on pr.sku_id = e.sku_id and pr.status = 'valid'
left join lateral (
  select m.url from dpg_catalog.media m
  where m.status <> 'excluded' and m.role in ('photo', 'option') and (m.sku_id = e.sku_id or (m.product_id = e.product_id and m.sku_id is null))
  order by (m.status = 'selected') desc, (m.sku_id is not null) desc, (m.source = 'manufacturer_site') desc, m.id
  limit 1
) img on true
where e.can_list;
create view dpg_catalog.public_card with (security_barrier = true) as
select o.product_id, o.brand, o.market, o.product_key, o.name, o.official_title, o.type48,
       count(*)::int as option_count, (count(*) filter (where o.priced))::int as priced_option_count,
       min(o.price) as price_min, max(o.price) as price_max,
       bool_or(o.can_buy) as can_buy, bool_or(o.can_quote) as can_quote, bool_or(o.can_index) as can_index,
       (array_agg(o.image_url order by o.is_option, o.sku_id) filter (where o.image_url is not null))[1] as image_url
from dpg_catalog.public_option o
group by o.product_id, o.brand, o.market, o.product_key, o.name, o.official_title, o.type48;
create view dpg_catalog.public_code_lookup with (security_barrier = true) as
select k.brand, k.market, k.code_key, k.raw_code, k.role as code_role, o.sku_id, o.product_id, o.mfr_code, o.option_label, o.name, o.price, o.priced, o.can_buy, o.can_quote
from dpg_catalog.code k
join dpg_catalog.public_option o on o.sku_id = k.sku_id;
grant select on dpg_catalog.public_option, dpg_catalog.public_card, dpg_catalog.public_code_lookup to dpg_catalog_rw, dpg_catalog_ro;
drop index dpg_catalog.sku_brand_market_code_uq;
