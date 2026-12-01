-- test-pilot-slice step 6 (P5): the SAME fixture cases re-run AFTER the scale load (the fixture brands are filtered; scale codes never collide) plus independent-model checks at scale.
-- (derived from step 3) (P1 mapping/identity, P2 contextual facets, same-SKU rule, eligibility gates, search, PDP).
-- Each case records expected (hand-derived from the fixture, see the case table) vs actual in dpg_pilot.p_case_result; the postcheck requires all to pass.

-- P1: mapping classes and identity
select dpg_pilot.p_rec('SCL-R1', 'duplicate=2;exception_price=1;mapped_priced=18;mapped_unpriced=1;unknown_brand=1',
  (select string_agg(class || '=' || n, ';' order by class collate "C") from dpg_pilot.p_reconcile()));
select dpg_pilot.p_rec('SCL-R2', '23|23|0', (select count(*) from dpg_pilot.p_src_record)::text || '|' || (select count(*) from dpg_pilot.p_map)::text || '|'
  || (select count(*) from dpg_pilot.p_src_record r where not exists (select 1 from dpg_pilot.p_map m where m.src_id = r.src_id))::text);
select dpg_pilot.p_rec('SCL-R3', 'c23e5433b14a24ecc8557ed96410d7e9',
  (select md5(string_agg(p.id || ':' || p.slug || ':' || s.id || ':' || s.code, ';' order by s.id)) from dpg_pilot.p_product p join dpg_pilot.p_sku s on s.product_id = p.id where p.brand_id in (1, 2)));
-- the same code in two brands stays two SKUs; a duplicate source row never creates a SKU; an unknown brand creates nothing
select dpg_pilot.p_rec('SCL-R4', '2|20', (select count(*) from dpg_pilot.p_sku where code = 'A-100')::text || '|' || (select count(*) from dpg_pilot.p_sku where product_id <= 12)::text);

-- P2: eligible product lists (distinct Products, same-SKU rule, OR inside a facet, AND between facets, price on the same SKU)
select dpg_pilot.p_rec(v.id, v.expected,
  (select coalesce(string_agg(slug, ',' order by slug collate "C"), '') from dpg_pilot.p_list_products(v.f || '{"brands":["PBA","PBB"]}', 100, 0) where product_id is not null))
from (values
  ('SCL-L01', '{}'::jsonb, 'toilet-candidate-a,toilet-none-b,toilet-one-a,toilet-one-b,toilet-trap-a,toilet-two-a,toilet-two-b,toilet-unknown-b,toilet-wall-a'),
  ('SCL-L02', '{"facets":{"type":["one-piece"]}}', 'toilet-none-b,toilet-one-a,toilet-one-b,toilet-unknown-b'),
  ('SCL-L03', '{"facets":{"type":["one-piece","two-piece"]}}', 'toilet-candidate-a,toilet-none-b,toilet-one-a,toilet-one-b,toilet-trap-a,toilet-two-a,toilet-two-b,toilet-unknown-b'),
  ('SCL-L04', '{"facets":{"color":["white"]}}', 'toilet-none-b,toilet-one-a,toilet-one-b,toilet-trap-a,toilet-two-a,toilet-two-b,toilet-unknown-b,toilet-wall-a'),
  ('SCL-L05', '{"facets":{"color":["white"],"flush":["dual"]}}', 'toilet-none-b,toilet-one-a,toilet-one-b,toilet-two-a,toilet-unknown-b,toilet-wall-a'),
  ('SCL-L06', '{"facets":{"mount":["floor"]}}', 'toilet-candidate-a,toilet-none-b,toilet-one-a,toilet-one-b,toilet-trap-a,toilet-two-a,toilet-two-b,toilet-unknown-b'),
  ('SCL-L07', '{"facets":{"color":["white"],"mount":["floor"]}}', 'toilet-none-b,toilet-one-a,toilet-one-b,toilet-trap-a,toilet-two-a,toilet-two-b'),
  ('SCL-L08', '{"facets":{"finish":["none"]}}', 'toilet-none-b'),
  ('SCL-L09', '{"price_min":3000000,"price_max":5000000}', 'toilet-candidate-a,toilet-none-b,toilet-one-a,toilet-trap-a,toilet-two-a,toilet-two-b,toilet-unknown-b'),
  ('SCL-L10', '{"facets":{"color":["white"]},"price_min":3000000,"price_max":5000000}', 'toilet-none-b,toilet-one-a,toilet-trap-a,toilet-two-a,toilet-unknown-b'),
  ('SCL-L11', '{"facets":{"color":["black"]}}', 'toilet-none-b,toilet-one-a,toilet-trap-a,toilet-two-b'),
  ('SCL-L12', '{"facets":{"color":["white"],"finish":["glossy"]}}', ''),
  ('SCL-L13', '{"facets":{"color":["magenta"]}}', '')
) as v (id, f, expected);
-- brand filter only
select dpg_pilot.p_rec('SCL-L14', 'toilet-none-b,toilet-one-b,toilet-two-b,toilet-unknown-b',
  (select string_agg(slug, ',' order by slug collate "C") from dpg_pilot.p_list_products('{"brands":["PBB"]}', 100, 0) where product_id is not null));

-- pages: disjoint and complete, out-of-range is a recoverable page state (not an error)
select dpg_pilot.p_rec('SCL-P1', '9|9|ok', (select count(*) from (select product_id from dpg_pilot.p_list_products('{"brands":["PBA","PBB"]}', 4, 0) union all
   select product_id from dpg_pilot.p_list_products('{"brands":["PBA","PBB"]}', 4, 4) union all select product_id from dpg_pilot.p_list_products('{"brands":["PBA","PBB"]}', 4, 8)) x where product_id is not null)::text
  || '|' || (select count(distinct product_id) from (select product_id from dpg_pilot.p_list_products('{"brands":["PBA","PBB"]}', 4, 0) union all
   select product_id from dpg_pilot.p_list_products('{"brands":["PBA","PBB"]}', 4, 4) union all select product_id from dpg_pilot.p_list_products('{"brands":["PBA","PBB"]}', 4, 8)) x where product_id is not null)::text
  || '|' || (select page_state from dpg_pilot.p_list_products('{"brands":["PBA","PBB"]}', 4, 0) limit 1));
select dpg_pilot.p_rec('SCL-P2', '0|9|beyond_last', (select count(product_id) from dpg_pilot.p_list_products('{"brands":["PBA","PBB"]}', 4, 20))::text || '|'
  || (select max(total_products) from dpg_pilot.p_list_products('{"brands":["PBA","PBB"]}', 4, 20))::text || '|' || (select max(page_state) from dpg_pilot.p_list_products('{"brands":["PBA","PBB"]}', 4, 20)));
select dpg_pilot.p_rec('SCL-P3', '0|0|empty', (select count(product_id) from dpg_pilot.p_list_products('{"facets":{"color":["magenta"]},"brands":["PBA"]}', 4, 0))::text || '|'
  || (select max(total_products) from dpg_pilot.p_list_products('{"facets":{"color":["magenta"]},"brands":["PBA"]}', 4, 0))::text || '|'
  || (select max(page_state) from dpg_pilot.p_list_products('{"facets":{"color":["magenta"]},"brands":["PBA"]}', 4, 0)));

-- representative SKU always satisfies the selection; usable price first, lowest price
select dpg_pilot.p_rec('SCL-S1', 'toilet-candidate-a:A-1100,toilet-none-b:B-600,toilet-one-a:A-100,toilet-one-b:B-100,toilet-trap-a:A-900,toilet-two-a:A-200,toilet-two-b:B-200,toilet-unknown-b:B-500,toilet-wall-a:A-300',
  (select string_agg(slug || ':' || rep_sku, ',' order by slug collate "C") from dpg_pilot.p_list_products('{"brands":["PBA","PBB"]}', 100, 0) where product_id is not null));
select dpg_pilot.p_rec('SCL-S2', 'toilet-none-b:B-601,toilet-one-a:A-101,toilet-trap-a:A-901,toilet-two-b:B-201',
  (select string_agg(slug || ':' || rep_sku, ',' order by slug collate "C") from dpg_pilot.p_list_products('{"facets":{"color":["black"]},"brands":["PBA","PBB"]}', 100, 0) where product_id is not null));

-- contextual facet counts (CI-08): every OTHER selection applied; single-option facets are dropped
select dpg_pilot.p_rec(v.id, v.expected,
  (select string_agg(facet || ':' || option || '=' || n, ';' order by facet collate "C", option collate "C") from dpg_pilot.p_facet_counts(v.f || '{"brands":["PBA","PBB"]}') where v.facet_only is null or facet = v.facet_only))
from (values
  ('SCL-F1', '{}'::jsonb, null::text, 'color:black=4;color:bone=4;color:white=8;finish:glossy=1;finish:none=1;flush:dual=8;flush:single=2;mount:floor=8;mount:wall=1;type:one-piece=4;type:two-piece=4;type:wall-hung=1'),
  ('SCL-F2', '{"facets":{"type":["one-piece"]}}', null, 'color:black=2;color:bone=2;color:white=4;finish:glossy=1;finish:none=1;type:one-piece=4;type:two-piece=4;type:wall-hung=1'),
  ('SCL-F3', '{"facets":{"color":["white"]}}', 'type', 'type:one-piece=4;type:two-piece=3;type:wall-hung=1')
) as v (id, f, facet_only, expected);

-- search (CI-11): exact / normalized / prefix, same code in two brands = two labelled hits, hidden / unlisted / fail-closed = no hit, wildcard is literal
select dpg_pilot.p_rec(v.id, v.expected, (select coalesce(string_agg(match_kind || ':' || brand_code || ':' || sku_code, ';' order by match_kind collate "C", brand_code collate "C", sku_code collate "C"), '') from dpg_pilot.p_search(v.q)))
from (values
  ('SCL-Q1', 'A-100', 'exact:PBA:A-100;exact:PBB:A-100'),
  ('SCL-Q2', 'a-100', 'normalized:PBA:A-100;normalized:PBB:A-100'),
  ('SCL-Q3', 'A-1', 'prefix:PBA:A-100;prefix:PBA:A-101;prefix:PBA:A-1100;prefix:PBA:A-1101;prefix:PBB:A-100'),
  ('SCL-Q4', 'B-300', ''), ('SCL-Q5', 'B-400', ''), ('SCL-Q6', 'A-800', ''), ('SCL-Q7', '', ''), ('SCL-Q8', 'A-%', ''), ('SCL-Q9', '  A-200  ', 'exact:PBA:A-200')
) as v (id, q, expected);

-- PDP (CI-12, CI-10, CI-15): unlisted-with-rule works, hidden and fail-closed give a generic nothing, invalid sku is never substituted
select dpg_pilot.p_rec(v.id, v.expected, coalesce(
  (select case when j ->> 'selectionRequired' = 'true' then 'selectionRequired:' || (j -> 'skus')::text
               else (j ->> 'sku') || ':' || coalesce(j ->> 'price', 'null') || ':' || (j ->> 'priceState') || ':buy=' || (j ->> 'buy') || ':rfq=' || (j ->> 'rfq') end
   from (select dpg_pilot.p_pdp(v.slug, v.sku) as j) q where j is not null), 'none'))
from (values
  ('SCL-D1', 'toilet-unlisted-b', null::text, 'B-300:4000000:usable:buy=true:rfq=true'),
  ('SCL-D2', 'toilet-hidden-b', null, 'none'),
  ('SCL-D3', 'toilet-unlisted-norule-a', null, 'none'),
  ('SCL-D4', 'toilet-one-a', null, 'selectionRequired:["A-100", "A-101"]'),
  ('SCL-D5', 'toilet-one-a', 'A-100', 'A-100:5000000:usable:buy=true:rfq=true'),
  ('SCL-D6', 'toilet-one-a', 'Z-9', 'none'),
  ('SCL-D7', 'toilet-wall-a', 'A-300', 'A-300:null:exception:buy=false:rfq=true'),
  ('SCL-D8', 'toilet-two-a', 'A-201', 'A-201:null:unpriced:buy=false:rfq=true'),
  ('SCL-D9', 'toilet-two-b', 'B-200', 'B-200:2800000:usable:buy=false:rfq=true'),
  ('SCL-D10', 'toilet-one-b', 'A-100', 'A-100:6200000:usable:buy=true:rfq=true')
) as v (id, slug, sku, expected);

-- eligibility is independent of stock and of discovery for the transaction gates (CM-06)
select dpg_pilot.p_rec('SCL-G1', 'true|true|false|false|true', dpg_pilot.p_buy_ok(601)::text || '|' || dpg_pilot.p_rfq_ok(601)::text || '|' || dpg_pilot.p_buy_ok(701)::text || '|' || dpg_pilot.p_rfq_ok(801)::text || '|' || dpg_pilot.p_rfq_ok(301)::text);

-- independent Python model of the generator (eligible = public and discoverable: n % 29 <> 0 and n % 17 <> 0)
select dpg_pilot.p_rec('SCL-M1', '16132', (select max(total_products) from dpg_pilot.p_list_products('{"brands":["PBS"]}', 1, 0))::text);
select dpg_pilot.p_rec('SCL-M2', 'one-piece=5377;two-piece=5378;wall-hung=5377', (select string_agg(option || '=' || n, ';' order by option collate "C") from dpg_pilot.p_facet_counts('{"brands":["PBS"]}') where facet = 'type'));
select dpg_pilot.p_rec('SCL-M3', 'beige=2689;black=2689;blue=2688;bone=2689;grey=2689;white=2688', (select string_agg(option || '=' || n, ';' order by option collate "C") from dpg_pilot.p_facet_counts('{"brands":["PBS"]}') where facet = 'color'));
select dpg_pilot.p_rec('SCL-M4', '2688', (select max(total_products) from dpg_pilot.p_list_products('{"brands":["PBS"],"facets":{"type":["one-piece"],"color":["white"]}}', 1, 0))::text);
select dpg_pilot.p_rec('SCL-M5', '1696', (select max(total_products) from dpg_pilot.p_list_products('{"brands":["PBS"],"price_min":3000000,"price_max":4000000}', 1, 0))::text);
select dpg_pilot.p_rec('SCL-M6', 'scale-16000,scale-8000,scale-1679', (select string_agg(slug, ',' order by rn) from (select slug, row_number() over () as rn from dpg_pilot.p_list_products('{"brands":["PBS"]}', 3, 0)) x));
select dpg_pilot.p_rec('SCL-M7', 'exact:PBS:SC-100', (select string_agg(match_kind || ':' || brand_code || ':' || sku_code, ';') from dpg_pilot.p_search('SC-100') where sku_code = 'SC-100'));
select dpg_pilot.p_rec('SCL-M8', 'exact:PBS:SC-1771;prefix:PBS:SC-17710;prefix:PBS:SC-17711;prefix:PBS:SC-17712;prefix:PBS:SC-17713;prefix:PBS:SC-17715;prefix:PBS:SC-17716;prefix:PBS:SC-17717;prefix:PBS:SC-17718', (select string_agg(match_kind || ':' || brand_code || ':' || sku_code, ';' order by sku_code collate "C") from dpg_pilot.p_search('SC-1771')));
select dpg_pilot.p_rec('SCL-M9', '50|16132|ok', (select count(product_id)::text || '|' || max(total_products)::text || '|' || max(page_state) from dpg_pilot.p_list_products('{"brands":["PBS"]}', 50, 50)));
