-- test-pilot-slice step 3: catalogue verification (P1 mapping/identity, P2 contextual facets, same-SKU rule, eligibility gates, search, PDP).
-- Each case records expected (hand-derived from the fixture, see the case table) vs actual in dpg_pilot.p_case_result; the postcheck requires all to pass.

-- P1: mapping classes and identity
select dpg_pilot.p_rec('CAT-R1', 'duplicate=2;exception_price=1;mapped_priced=18;mapped_unpriced=1;unknown_brand=1',
  (select string_agg(class || '=' || n, ';' order by class collate "C") from dpg_pilot.p_reconcile()));
select dpg_pilot.p_rec('CAT-R2', '23|23|0', (select count(*) from dpg_pilot.p_src_record)::text || '|' || (select count(*) from dpg_pilot.p_map)::text || '|'
  || (select count(*) from dpg_pilot.p_src_record r where not exists (select 1 from dpg_pilot.p_map m where m.src_id = r.src_id))::text);
select dpg_pilot.p_rec('CAT-R3', 'c23e5433b14a24ecc8557ed96410d7e9',
  (select md5(string_agg(p.id || ':' || p.slug || ':' || s.id || ':' || s.code, ';' order by s.id)) from dpg_pilot.p_product p join dpg_pilot.p_sku s on s.product_id = p.id));
-- the same code in two brands stays two SKUs; a duplicate source row never creates a SKU; an unknown brand creates nothing
select dpg_pilot.p_rec('CAT-R4', '2|20', (select count(*) from dpg_pilot.p_sku where code = 'A-100')::text || '|' || (select count(*) from dpg_pilot.p_sku)::text);

-- P2: eligible product lists (distinct Products, same-SKU rule, OR inside a facet, AND between facets, price on the same SKU)
select dpg_pilot.p_rec(v.id, v.expected,
  (select coalesce(string_agg(slug, ',' order by slug collate "C"), '') from dpg_pilot.p_list_products(v.f || '{"brands":["PBA","PBB"]}', 100, 0) where product_id is not null))
from (values
  ('CAT-L01', '{}'::jsonb, 'toilet-candidate-a,toilet-none-b,toilet-one-a,toilet-one-b,toilet-trap-a,toilet-two-a,toilet-two-b,toilet-unknown-b,toilet-wall-a'),
  ('CAT-L02', '{"facets":{"type":["one-piece"]}}', 'toilet-none-b,toilet-one-a,toilet-one-b,toilet-unknown-b'),
  ('CAT-L03', '{"facets":{"type":["one-piece","two-piece"]}}', 'toilet-candidate-a,toilet-none-b,toilet-one-a,toilet-one-b,toilet-trap-a,toilet-two-a,toilet-two-b,toilet-unknown-b'),
  ('CAT-L04', '{"facets":{"color":["white"]}}', 'toilet-none-b,toilet-one-a,toilet-one-b,toilet-trap-a,toilet-two-a,toilet-two-b,toilet-unknown-b,toilet-wall-a'),
  ('CAT-L05', '{"facets":{"color":["white"],"flush":["dual"]}}', 'toilet-none-b,toilet-one-a,toilet-one-b,toilet-two-a,toilet-unknown-b,toilet-wall-a'),
  ('CAT-L06', '{"facets":{"mount":["floor"]}}', 'toilet-candidate-a,toilet-none-b,toilet-one-a,toilet-one-b,toilet-trap-a,toilet-two-a,toilet-two-b,toilet-unknown-b'),
  ('CAT-L07', '{"facets":{"color":["white"],"mount":["floor"]}}', 'toilet-none-b,toilet-one-a,toilet-one-b,toilet-trap-a,toilet-two-a,toilet-two-b'),
  ('CAT-L08', '{"facets":{"finish":["none"]}}', 'toilet-none-b'),
  ('CAT-L09', '{"price_min":3000000,"price_max":5000000}', 'toilet-candidate-a,toilet-none-b,toilet-one-a,toilet-trap-a,toilet-two-a,toilet-two-b,toilet-unknown-b'),
  ('CAT-L10', '{"facets":{"color":["white"]},"price_min":3000000,"price_max":5000000}', 'toilet-none-b,toilet-one-a,toilet-trap-a,toilet-two-a,toilet-unknown-b'),
  ('CAT-L11', '{"facets":{"color":["black"]}}', 'toilet-none-b,toilet-one-a,toilet-trap-a,toilet-two-b'),
  ('CAT-L12', '{"facets":{"color":["white"],"finish":["glossy"]}}', ''),
  ('CAT-L13', '{"facets":{"color":["magenta"]}}', '')
) as v (id, f, expected);
-- brand filter only
select dpg_pilot.p_rec('CAT-L14', 'toilet-none-b,toilet-one-b,toilet-two-b,toilet-unknown-b',
  (select string_agg(slug, ',' order by slug collate "C") from dpg_pilot.p_list_products('{"brands":["PBB"]}', 100, 0) where product_id is not null));

-- pages: disjoint and complete, out-of-range is a recoverable page state (not an error)
select dpg_pilot.p_rec('CAT-P1', '9|9|ok', (select count(*) from (select product_id from dpg_pilot.p_list_products('{"brands":["PBA","PBB"]}', 4, 0) union all
   select product_id from dpg_pilot.p_list_products('{"brands":["PBA","PBB"]}', 4, 4) union all select product_id from dpg_pilot.p_list_products('{"brands":["PBA","PBB"]}', 4, 8)) x where product_id is not null)::text
  || '|' || (select count(distinct product_id) from (select product_id from dpg_pilot.p_list_products('{"brands":["PBA","PBB"]}', 4, 0) union all
   select product_id from dpg_pilot.p_list_products('{"brands":["PBA","PBB"]}', 4, 4) union all select product_id from dpg_pilot.p_list_products('{"brands":["PBA","PBB"]}', 4, 8)) x where product_id is not null)::text
  || '|' || (select page_state from dpg_pilot.p_list_products('{"brands":["PBA","PBB"]}', 4, 0) limit 1));
select dpg_pilot.p_rec('CAT-P2', '0|9|beyond_last', (select count(product_id) from dpg_pilot.p_list_products('{"brands":["PBA","PBB"]}', 4, 20))::text || '|'
  || (select max(total_products) from dpg_pilot.p_list_products('{"brands":["PBA","PBB"]}', 4, 20))::text || '|' || (select max(page_state) from dpg_pilot.p_list_products('{"brands":["PBA","PBB"]}', 4, 20)));
select dpg_pilot.p_rec('CAT-P3', '0|0|empty', (select count(product_id) from dpg_pilot.p_list_products('{"facets":{"color":["magenta"]},"brands":["PBA"]}', 4, 0))::text || '|'
  || (select max(total_products) from dpg_pilot.p_list_products('{"facets":{"color":["magenta"]},"brands":["PBA"]}', 4, 0))::text || '|'
  || (select max(page_state) from dpg_pilot.p_list_products('{"facets":{"color":["magenta"]},"brands":["PBA"]}', 4, 0)));

-- representative SKU always satisfies the selection; usable price first, lowest price
select dpg_pilot.p_rec('CAT-S1', 'toilet-candidate-a:A-1100,toilet-none-b:B-600,toilet-one-a:A-100,toilet-one-b:B-100,toilet-trap-a:A-900,toilet-two-a:A-200,toilet-two-b:B-200,toilet-unknown-b:B-500,toilet-wall-a:A-300',
  (select string_agg(slug || ':' || rep_sku, ',' order by slug collate "C") from dpg_pilot.p_list_products('{"brands":["PBA","PBB"]}', 100, 0) where product_id is not null));
select dpg_pilot.p_rec('CAT-S2', 'toilet-none-b:B-601,toilet-one-a:A-101,toilet-trap-a:A-901,toilet-two-b:B-201',
  (select string_agg(slug || ':' || rep_sku, ',' order by slug collate "C") from dpg_pilot.p_list_products('{"facets":{"color":["black"]},"brands":["PBA","PBB"]}', 100, 0) where product_id is not null));

-- contextual facet counts (CI-08): every OTHER selection applied; single-option facets are dropped
select dpg_pilot.p_rec(v.id, v.expected,
  (select string_agg(facet || ':' || option || '=' || n, ';' order by facet collate "C", option collate "C") from dpg_pilot.p_facet_counts(v.f || '{"brands":["PBA","PBB"]}') where v.facet_only is null or facet = v.facet_only))
from (values
  ('CAT-F1', '{}'::jsonb, null::text, 'color:black=4;color:bone=4;color:white=8;finish:glossy=1;finish:none=1;flush:dual=8;flush:single=2;mount:floor=8;mount:wall=1;type:one-piece=4;type:two-piece=4;type:wall-hung=1'),
  ('CAT-F2', '{"facets":{"type":["one-piece"]}}', null, 'color:black=2;color:bone=2;color:white=4;finish:glossy=1;finish:none=1;type:one-piece=4;type:two-piece=4;type:wall-hung=1'),
  ('CAT-F3', '{"facets":{"color":["white"]}}', 'type', 'type:one-piece=4;type:two-piece=3;type:wall-hung=1')
) as v (id, f, facet_only, expected);

-- search (CI-11): exact / normalized / prefix, same code in two brands = two labelled hits, hidden / unlisted / fail-closed = no hit, wildcard is literal
select dpg_pilot.p_rec(v.id, v.expected, (select coalesce(string_agg(match_kind || ':' || brand_code || ':' || sku_code, ';' order by match_kind collate "C", brand_code collate "C", sku_code collate "C"), '') from dpg_pilot.p_search(v.q)))
from (values
  ('CAT-Q1', 'A-100', 'exact:PBA:A-100;exact:PBB:A-100'),
  ('CAT-Q2', 'a-100', 'normalized:PBA:A-100;normalized:PBB:A-100'),
  ('CAT-Q3', 'A-1', 'prefix:PBA:A-100;prefix:PBA:A-101;prefix:PBA:A-1100;prefix:PBA:A-1101;prefix:PBB:A-100'),
  ('CAT-Q4', 'B-300', ''), ('CAT-Q5', 'B-400', ''), ('CAT-Q6', 'A-800', ''), ('CAT-Q7', '', ''), ('CAT-Q8', 'A-%', ''), ('CAT-Q9', '  A-200  ', 'exact:PBA:A-200')
) as v (id, q, expected);

-- PDP (CI-12, CI-10, CI-15): unlisted-with-rule works, hidden and fail-closed give a generic nothing, invalid sku is never substituted
select dpg_pilot.p_rec(v.id, v.expected, coalesce(
  (select case when j ->> 'selectionRequired' = 'true' then 'selectionRequired:' || (j -> 'skus')::text
               else (j ->> 'sku') || ':' || coalesce(j ->> 'price', 'null') || ':' || (j ->> 'priceState') || ':buy=' || (j ->> 'buy') || ':rfq=' || (j ->> 'rfq') end
   from (select dpg_pilot.p_pdp(v.slug, v.sku) as j) q where j is not null), 'none'))
from (values
  ('CAT-D1', 'toilet-unlisted-b', null::text, 'B-300:4000000:usable:buy=true:rfq=true'),
  ('CAT-D2', 'toilet-hidden-b', null, 'none'),
  ('CAT-D3', 'toilet-unlisted-norule-a', null, 'none'),
  ('CAT-D4', 'toilet-one-a', null, 'selectionRequired:["A-100", "A-101"]'),
  ('CAT-D5', 'toilet-one-a', 'A-100', 'A-100:5000000:usable:buy=true:rfq=true'),
  ('CAT-D6', 'toilet-one-a', 'Z-9', 'none'),
  ('CAT-D7', 'toilet-wall-a', 'A-300', 'A-300:null:exception:buy=false:rfq=true'),
  ('CAT-D8', 'toilet-two-a', 'A-201', 'A-201:null:unpriced:buy=false:rfq=true'),
  ('CAT-D9', 'toilet-two-b', 'B-200', 'B-200:2800000:usable:buy=false:rfq=true'),
  ('CAT-D10', 'toilet-one-b', 'A-100', 'A-100:6200000:usable:buy=true:rfq=true')
) as v (id, slug, sku, expected);

-- eligibility is independent of stock and of discovery for the transaction gates (CM-06)
select dpg_pilot.p_rec('CAT-G1', 'true|true|false|false|true', dpg_pilot.p_buy_ok(601)::text || '|' || dpg_pilot.p_rfq_ok(601)::text || '|' || dpg_pilot.p_buy_ok(701)::text || '|' || dpg_pilot.p_rfq_ok(801)::text || '|' || dpg_pilot.p_rfq_ok(301)::text);
