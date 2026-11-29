with p as (
  select id, brand_id, is_active, stock_status, price_state, sale_status, sellable_status,
         canonical_price_status as cps, price, regular_price_vnd as reg, promotional_price_vnd as promo, online_voucher_amount_vnd as v
  from dpg_app.products where brand_id in (1, 2)),
t as (
  select p.id, p.brand_id, p.is_active, p.cps, p.price, p.reg, p.promo, p.v,
         (stock_status is not distinct from 'discontinued') as s1, (price_state is not distinct from 'discontinued') as s2,
         (sale_status is not distinct from 'discontinued') as s3, (sellable_status is not distinct from 'not_sellable') as s4,
         (stock_status is null or price_state is null or sale_status is null or sellable_status is null) as null_involved
  from p),
g as (
  select t.*,
         case when s1 and s2 and s3 and s4 then case when cps is null or cps = 'DISCONTINUED' then 'A' else 'B' end
              when cps = 'DISCONTINUED' and not (s1 or s2 or s3 or s4) then 'C'
              when s1 and not (s2 or s3 or s4) then 'D' else '-' end as tier_nullsafe,
         case when cps = 'PRICE_VERIFIED' then
         case when reg >= 1 and (promo is null or (promo >= 1 and promo < reg)) then 'P1' else 'P2' end
       when cps = 'CONTACT_VERIFIED' then case when coalesce(price,0) > 0 then 'P3' else 'P4' end
       when cps = 'DISCONTINUED' then case when coalesce(price,0) > 0 then 'P5' else 'P7' end
       when cps is null then case when coalesce(price,0) > 0 then 'P6a' else 'P7' end
       else case when coalesce(price,0) > 0 then 'P6b' else 'P7' end end as price_class,
         (reg is not null or promo is not null) as has_canonical_amount,
         (promo is not null and reg is not null and promo > reg) as promo_exceeds_regular,
         (coalesce(price, 0) > 0) as legacy_positive,
         case when v is null then 'none' when v >= 1 and v < coalesce(promo, reg, price, 0) then 'below_selling_price' else 'not_below_selling_price' end as voucher_state
  from t),
agg as (
  select brand_id, is_active, tier_nullsafe, null_involved, price_class, has_canonical_amount, promo_exceeds_regular, legacy_positive, voucher_state,
         count(*) as n, md5(string_agg(id::text, ',' order by id)) as id_fingerprint
  from g
  group by brand_id, is_active, tier_nullsafe, null_involved, price_class, has_canonical_amount, promo_exceeds_regular, legacy_positive, voucher_state)
select a.*, count(*) over () as total_rows
from agg a
order by brand_id, is_active, tier_nullsafe, null_involved, price_class, has_canonical_amount, promo_exceeds_regular, legacy_positive, voucher_state
limit 301
