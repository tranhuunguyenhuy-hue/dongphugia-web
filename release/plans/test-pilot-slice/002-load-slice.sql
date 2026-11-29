-- test-pilot-slice step 2: synthetic "toilet slice" (two synthetic brands, 12 products, 20 SKUs) with deliberate traps for CI-01..CI-16.
-- Fully synthetic names and codes (PBA / PBB); no crawl, no real record. Inserts only into pilot-owned tables.

insert into dpg_pilot.p_brand (id, code, name) values (1, 'PBA', 'Pilot Brand A'), (2, 'PBB', 'Pilot Brand B');

insert into dpg_pilot.p_product (id, brand_id, slug, name, is_public, discoverable, indexable, rule_ref) values
  (1, 1, 'toilet-one-a', 'Pilot one-piece A', true, true, true, null),
  (2, 1, 'toilet-two-a', 'Pilot two-piece A', true, true, true, null),
  (3, 1, 'toilet-wall-a', 'Pilot wall-hung A', true, true, true, null),
  (4, 2, 'toilet-one-b', 'Pilot one-piece B', true, true, true, null),
  (5, 2, 'toilet-two-b', 'Pilot two-piece B', true, true, true, null),
  (6, 2, 'toilet-unlisted-b', 'Pilot unlisted B (approved rule)', true, false, false, 'RULE-1'),
  (7, 2, 'toilet-hidden-b', 'Pilot hidden B', false, false, false, null),
  (8, 1, 'toilet-unlisted-norule-a', 'Pilot unlisted without rule A', true, false, false, null),
  (9, 1, 'toilet-trap-a', 'Pilot same-SKU trap A', true, true, true, null),
  (10, 2, 'toilet-unknown-b', 'Pilot unknown-override B', true, true, true, null),
  (11, 1, 'toilet-candidate-a', 'Pilot candidate-colour A', true, true, true, null),
  (12, 2, 'toilet-none-b', 'Pilot verified-none B', true, true, true, null);

-- price_state: usable (amount), unpriced (null), exception (amount hidden, RFQ only)
insert into dpg_pilot.p_sku (id, product_id, brand_id, code, is_public, sellable, sale_unit_verified, rfq_ok, price_state, price_vnd)
select v.id, v.product_id, p.brand_id, v.code, v.is_public, v.sellable, v.sale_unit_verified, v.rfq_ok, v.price_state, v.price_vnd
from (values
  (101, 1, 'A-100', true, true, true, true, 'usable', 5000000),
  (102, 1, 'A-101', true, true, true, true, 'usable', 5500000),
  (201, 2, 'A-200', true, true, true, true, 'usable', 3000000),
  (202, 2, 'A-201', true, false, true, true, 'unpriced', null),
  (301, 3, 'A-300', true, false, true, true, 'exception', null),
  (401, 4, 'B-100', true, true, true, true, 'usable', 6000000),
  (402, 4, 'A-100', true, true, true, true, 'usable', 6200000),
  (501, 5, 'B-200', true, false, true, true, 'usable', 2800000),
  (502, 5, 'B-201', true, true, true, true, 'usable', 3100000),
  (601, 6, 'B-300', true, true, true, true, 'usable', 4000000),
  (701, 7, 'B-400', true, true, true, true, 'usable', 4100000),
  (801, 8, 'A-800', true, true, true, true, 'usable', 3900000),
  (901, 9, 'A-900', true, true, true, true, 'usable', 4000000),
  (902, 9, 'A-901', true, true, true, true, 'usable', 4200000),
  (1001, 10, 'B-500', true, true, true, true, 'usable', 3500000),
  (1002, 10, 'B-501', true, true, true, true, 'usable', 3600000),
  (1101, 11, 'A-1100', true, true, true, true, 'usable', 3200000),
  (1102, 11, 'A-1101', true, true, true, true, 'usable', 3300000),
  (1201, 12, 'B-600', true, true, true, true, 'usable', 4500000),
  (1202, 12, 'B-601', true, true, true, true, 'usable', 4600000)
) as v (id, product_id, code, is_public, sellable, sale_unit_verified, rfq_ok, price_state, price_vnd)
join dpg_pilot.p_product p on p.id = v.product_id;

-- product-level typed attributes (verified); id = product * 10 + n
insert into dpg_pilot.p_attr (id, product_id, sku_id, facet, option, status)
select p.id * 100 + f.n, p.id, null, f.facet, f.option, 'verified'
from dpg_pilot.p_product p
join (values
  (1, 'type', 'one-piece', 1), (1, 'flush', 'dual', 2), (1, 'mount', 'floor', 3),
  (2, 'type', 'two-piece', 1), (2, 'flush', 'dual', 2), (2, 'mount', 'floor', 3),
  (3, 'type', 'wall-hung', 1), (3, 'flush', 'dual', 2), (3, 'mount', 'wall', 3),
  (4, 'type', 'one-piece', 1), (4, 'flush', 'dual', 2), (4, 'mount', 'floor', 3),
  (5, 'type', 'two-piece', 1), (5, 'flush', 'single', 2), (5, 'mount', 'floor', 3),
  (6, 'type', 'one-piece', 1), (6, 'flush', 'dual', 2), (6, 'mount', 'floor', 3),
  (7, 'type', 'one-piece', 1), (7, 'flush', 'dual', 2), (7, 'mount', 'floor', 3),
  (8, 'type', 'two-piece', 1), (8, 'flush', 'dual', 2), (8, 'mount', 'floor', 3),
  (9, 'type', 'two-piece', 1), (9, 'flush', 'dual', 2), (9, 'mount', 'floor', 3),
  (10, 'type', 'one-piece', 1), (10, 'flush', 'dual', 2), (10, 'mount', 'floor', 3),
  (11, 'type', 'two-piece', 1), (11, 'flush', 'dual', 2), (11, 'mount', 'floor', 3),
  (12, 'type', 'one-piece', 1), (12, 'flush', 'dual', 2), (12, 'mount', 'floor', 3)
) as f (pid, facet, option, n) on f.pid = p.id;

-- SKU-level attributes: colour for every SKU, plus the overrides that exercise CI-02 / CI-07
insert into dpg_pilot.p_attr (id, product_id, sku_id, facet, option, status) values
  (900001, 1, 101, 'color', 'white', 'verified'), (900002, 1, 102, 'color', 'black', 'verified'),
  (900003, 2, 201, 'color', 'white', 'verified'), (900004, 2, 202, 'color', 'bone', 'verified'),
  (900005, 3, 301, 'color', 'white', 'verified'),
  (900006, 4, 401, 'color', 'white', 'verified'), (900007, 4, 402, 'color', 'bone', 'verified'),
  (900008, 5, 501, 'color', 'white', 'verified'), (900009, 5, 502, 'color', 'black', 'verified'),
  (900010, 6, 601, 'color', 'white', 'verified'), (900011, 7, 701, 'color', 'white', 'verified'), (900012, 8, 801, 'color', 'white', 'verified'),
  (900013, 9, 901, 'color', 'white', 'verified'), (900014, 9, 902, 'color', 'black', 'verified'),
  (900015, 10, 1001, 'color', 'white', 'verified'), (900016, 10, 1002, 'color', 'bone', 'verified'),
  (900017, 11, 1101, 'color', 'white', 'candidate'), (900018, 11, 1102, 'color', 'bone', 'verified'),
  (900019, 12, 1201, 'color', 'white', 'verified'), (900020, 12, 1202, 'color', 'black', 'verified'),
  -- same-SKU trap: SKU 901 is white but its flush is single (sku-level override of the Product value dual)
  (900021, 9, 901, 'flush', 'single', 'verified'),
  -- explicit unknown on SKU 1001 suppresses the Product value floor (inheritance stops)
  (900022, 10, 1001, 'mount', 'floor', 'unknown'),
  -- verified none matches only the reserved option none
  (900023, 12, 1201, 'finish', 'none', 'verified'), (900024, 12, 1202, 'finish', 'glossy', 'verified');

-- source records (synthetic legacy rows) and the mapping classes of P1: every source row is mapped or listed as an exception
insert into dpg_pilot.p_src_record (src_id, src_brand, src_code, src_price_text, src_state) values
  (1, 'PBA', 'A-100', '5000000', 'active'), (2, 'PBA', 'A-101', '5500000', 'active'), (3, 'PBA', 'A-200', '3000000', 'active'),
  (4, 'PBA', 'A-201', '', 'active'), (5, 'PBA', 'A-300', 'LIEN HE', 'active'), (6, 'PBB', 'B-100', '6000000', 'active'),
  (7, 'PBB', 'A-100', '6200000', 'active'), (8, 'PBB', 'B-200', '2800000', 'active'), (9, 'PBB', 'B-201', '3100000', 'active'),
  (10, 'PBB', 'B-300', '4000000', 'active'), (11, 'PBB', 'B-400', '4100000', 'retired'), (12, 'PBA', 'A-800', '3900000', 'active'),
  (13, 'PBA', 'A-900', '4000000', 'active'), (14, 'PBA', 'A-901', '4200000', 'active'), (15, 'PBB', 'B-500', '3500000', 'active'),
  (16, 'PBB', 'B-501', '3600000', 'active'), (17, 'PBA', 'A-1100', '3200000', 'active'), (18, 'PBA', 'A-1101', '3300000', 'active'),
  (19, 'PBB', 'B-600', '4500000', 'active'), (20, 'PBB', 'B-601', '4600000', 'active'),
  (21, 'PBA', 'A-100', '5000000', 'active'),   -- duplicate of source 1 (same brand and code)
  (22, 'PBB', 'A-100', '6200000', 'active'),   -- duplicate of source 7
  (23, 'ZZZ', 'Z-1', '1000000', 'active');     -- unknown brand: exception, nothing is created

insert into dpg_pilot.p_map (src_id, sku_id, class, reason)
select r.src_id, s.id,
  case when b.id is null then 'unknown_brand'
       when exists (select 1 from dpg_pilot.p_src_record o where o.src_brand = r.src_brand and o.src_code = r.src_code and o.src_id < r.src_id) then 'duplicate'
       when s.id is null then 'unmapped'
       when r.src_price_text ~ '^[0-9]+$' then 'mapped_priced'
       when coalesce(r.src_price_text, '') = '' then 'mapped_unpriced'
       else 'exception_price' end,
  case when b.id is null then 'brand not in the synthetic brand list'
       when exists (select 1 from dpg_pilot.p_src_record o where o.src_brand = r.src_brand and o.src_code = r.src_code and o.src_id < r.src_id) then 'merged into the lowest source id'
       when r.src_price_text !~ '^[0-9]*$' then 'non-numeric price text is never read as 0' end
from dpg_pilot.p_src_record r
left join dpg_pilot.p_brand b on b.code = r.src_brand
left join lateral (select min(k.id) as id from dpg_pilot.p_sku k where k.brand_id = b.id and k.code = r.src_code) s on true
order by r.src_id;
