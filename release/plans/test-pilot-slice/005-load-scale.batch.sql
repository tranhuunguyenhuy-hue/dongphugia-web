-- One idempotent batch (repeated by the executor until it changes 0 rows): up to 500 synthetic products (+1 SKU, 6 attribute rows each) with a size guard
-- inside the statement: current database size + 1.3 x the measured batch ceiling + 15 MiB reserve must stay <= 350 MiB, else the batch aborts (division by zero) and rolls back.
with guard as (
  select 1 / (case when pg_database_size(current_database()) + (13 * 1 * 1048576) / 10 + 15 * 1048576 <= 350 * 1048576 then 1 else 0 end) as ok
), br as (
  insert into dpg_pilot.p_brand (id, code, name) values (3, 'PBS', 'Pilot Brand Scale') on conflict do nothing
), nxt as (
  select g as n from generate_series(1, 17752) g, guard
  where not exists (select 1 from dpg_pilot.p_product x where x.id = 100000 + g) order by g limit 500
), p as (
  insert into dpg_pilot.p_product (id, brand_id, slug, name, is_public, discoverable, indexable, rule_ref)
  select 100000 + n, 3, 'scale-' || n, 'Pilot scale ' || n, (n % 29 <> 0), (n % 17 <> 0), (n % 17 <> 0), null from nxt
), s as (
  insert into dpg_pilot.p_sku (id, product_id, brand_id, code, is_public, sellable, sale_unit_verified, rfq_ok, price_state, price_vnd)
  select 1000000 + n, 100000 + n, 3, 'SC-' || n, true, true, true, true,
         case when n % 11 = 0 then 'unpriced' when n % 13 = 0 then 'exception' else 'usable' end,
         case when n % 11 = 0 or n % 13 = 0 then null else 2000000 + ((n * 7919) % 8000) * 1000 end from nxt
), a as (
  insert into dpg_pilot.p_attr (id, product_id, sku_id, facet, option, status)
  select 10000000 + n * 10 + k, 100000 + n, case when k >= 4 then 1000000 + n end, f.facet,
         case k when 1 then (array['one-piece', 'two-piece', 'wall-hung'])[n % 3 + 1] when 2 then (array['dual', 'single'])[n % 2 + 1]
                when 3 then case when n % 5 = 0 then 'wall' else 'floor' end when 4 then (array['white', 'black', 'bone', 'grey', 'beige', 'blue'])[n % 6 + 1]
                when 5 then (array['matte', 'glossy', 'none', 'satin'])[n % 4 + 1] else (array['ceramic', 'porcelain'])[(n % 7) % 2 + 1] end, 'verified'
  from nxt cross join (values (1, 'type'), (2, 'flush'), (3, 'mount'), (4, 'color'), (5, 'finish'), (6, 'material')) as f (k, facet)
)
select n from nxt
