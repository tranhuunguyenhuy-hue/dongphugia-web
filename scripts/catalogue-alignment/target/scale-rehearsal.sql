-- Project CA (#618) M1: full-size rehearsal of dpg_catalog on a disposable transaction. SYNTHETIC data only (SYN-* codes), TEST/local only.
-- The whole block ends with an exception, so NOTHING persists (no rows, no grant, no role membership; only burned sequence values and dead tuples).
-- The measurements come back in the error text `SCALE_REHEARSAL_REPORT {...}`. Refuses unless the target contract is synthetic and the catalogue is empty.
-- Shape follows the measured real catalogue: ~1,383 Cards, ~1,730 exact skus (a quarter of the Cards have two finish options), ~1,330 prices,
-- ~15k media rows (1 selected image per sku plus candidates and excluded rows), a batch change log, exceptions and D12 exceptions.
do $rehearsal$
declare
  rep jsonb := '{}';
  t timestamptz;
  best numeric;
  ms numeric;
  n bigint;
  r record;
  denied boolean := false;
  per int := 3;
  q text;
  qs jsonb := jsonb_build_object(
    'public_option_count', 'select count(*) from dpg_catalog.public_option',
    'public_card_page', $q$select * from dpg_catalog.public_card where type48 like 'T0%' order by price_min nulls last, product_id limit 24$q$,
    'public_card_filter_count', $q$select count(*) from dpg_catalog.public_card where brand = 'TOTO' and price_min <= 8000000$q$,
    'same_option_filter_count_price', $q$select count(distinct product_id) from dpg_catalog.public_option where option_label = 'Finish 1' and price <= 8000000$q$,
    'exact_code_lookup', $q$select * from dpg_catalog.public_code_lookup where brand = 'TOTO' and market = 'VN' and code_key = 'SYNC-00007'$q$,
    'readiness_summary', $q$select brand, count(*) filter (where data_ready), count(*) from dpg_catalog.sku_readiness group by 1$q$,
    'eligibility_summary', $q$select count(*) filter (where can_list), count(*) filter (where can_buy), count(*) filter (where can_quote), count(*) filter (where can_index) from dpg_catalog.sku_eligibility$q$
  );
  k text;
begin
  if not exists (select 1 from dpg_control.target_contract where environment in ('preview_synthetic', 'ci_synthetic') and production_data_allowed is false) then raise exception 'NOT_A_SYNTHETIC_TARGET'; end if;
  if (select count(*) from dpg_catalog.product) <> 0 or (select count(*) from dpg_catalog.sku) <> 0 then raise exception 'CATALOGUE_NOT_EMPTY'; end if;

  t := clock_timestamp();
  insert into dpg_catalog.source_document (brand, market, kind, authority, url, version, content_sha256)
  select case when g <= 980 then 'TOTO' else 'INAX' end, 'VN', 'product_page', 'manufacturer', 'https://example.invalid/syn/' || g, 'ca-official-parser/2', md5('d' || g) || md5('e' || g)
  from generate_series(1, 1415) g;
  insert into dpg_catalog.product (brand, market, product_key, official_title, display_name, type48, kind, lifecycle, source_document_id)
  select case when g <= 963 then 'TOTO' else 'INAX' end, 'VN', 'SYN-' || lpad(g::text, 5, '0'), 'Synthetic manufacturer item ' || g, 'Synthetic item ' || g,
         (array['T01','T02','T03.01','T04.01','T04.02','T05','T06.01','T07.01','T08.01','T09'])[1 + (g % 10)],
         case when g % 40 = 0 then 'part' else 'item' end, 'current', sd.id
  from generate_series(1, 1383) g
  join lateral (select id from dpg_catalog.source_document order by id offset (g - 1) limit 1) sd on true;
  -- skus: every 4th Card has two finish options, the rest one plain sku
  insert into dpg_catalog.sku (product_id, brand, market, mfr_code, option_label, is_option, specs, dimensions, msrp_vnd, description_chars, essential_missing, essential_from_dpg, status)
  select p.id, p.brand, p.market, 'SYNC-' || substr(p.product_key, 5) || case when x.k = 0 then '' else '#O' || x.k end,
         case when (substr(p.product_key, 5)::int % 4 = 0) then 'Finish ' || x.k else null end, (substr(p.product_key, 5)::int % 4 = 0),
         '[["Tâm xả","305 (mm)"],["Kích thước","L701 x W387 x H645 (mm)"],["Hệ thống xả","Tornado"],["Lượng nước sử dụng","4.5/3.0 (L)"],["Áp lực nước sử dụng","0.05~0.70 (Mpa)"],["Nguồn điện sử dụng","220~240 (V), 50/60 (Hz)"],["Công suất tiêu thụ","835~845 (W)"],["Note","bao gồm van dừng, bích nối sàn"]]'::jsonb,
         'L701 x W387 x H645 (mm)', 3000000 + (substr(p.product_key, 5)::int * 7919 % 40000000), 120,
         case when substr(p.product_key, 5)::int % 9 = 0 then array['rough_in'] else '{}'::text[] end,
         case when substr(p.product_key, 5)::int % 18 = 0 then array['rough_in'] else '{}'::text[] end,
         case when substr(p.product_key, 5)::int % 97 = 0 then 'held' else 'active' end
  from dpg_catalog.product p
  cross join lateral generate_series(0, case when substr(p.product_key, 5)::int % 4 = 0 then 1 else 0 end) x(k);
  insert into dpg_catalog.code (sku_id, brand, market, raw_code, code_key, role)
  select s.id, s.brand, s.market, s.mfr_code, upper(regexp_replace(s.mfr_code, '\s', '', 'g')), 'primary' from dpg_catalog.sku s;
  insert into dpg_catalog.code (sku_id, brand, market, raw_code, code_key, role)
  select s.id, s.brand, s.market, p.product_key, upper(regexp_replace(p.product_key, '\s', '', 'g')), 'page_title'
  from dpg_catalog.sku s join dpg_catalog.product p on p.id = s.product_id where not s.is_option;
  insert into dpg_catalog.price (sku_id, source, legacy_product_id, list_price, sale_price, price, as_of, basis)
  select s.id, 'dpg_hita', s.id + 100000, s.msrp_vnd, s.msrp_vnd * 0.9, round(s.msrp_vnd * 0.9 / 1000) * 1000, '2026-07-02', case when s.id % 5 = 0 then 'adapter_rule' else 'exact' end
  from dpg_catalog.sku s where s.id % 100 < 77;
  insert into dpg_catalog.legacy_link (sku_id, legacy_product_id, legacy_slug, match, rule)
  select s.id, s.id + 100000, 'syn-' || s.id, case when s.id % 5 = 0 then 'adapter_rule' else 'exact' end, 'same code' from dpg_catalog.sku s where s.id % 100 < 80;
  -- media: one selected manufacturer image per sku (Card-level for plain skus, option-level for finish options) plus candidates and excluded rows
  insert into dpg_catalog.media (product_id, sku_id, url, source, rights, role, status, selection_reason)
  select case when s.is_option then null else s.product_id end, case when s.is_option then s.id else null end, 'https://example.invalid/mfr/' || s.id || '.png', 'manufacturer_site', 'manufacturer_authorized',
         case when s.is_option then 'option' else 'photo' end, 'selected', case when s.is_option then 'manufacturer_option_image' else 'manufacturer_card_photo' end
  from dpg_catalog.sku s;
  insert into dpg_catalog.media (product_id, sku_id, url, source, rights, role, status, selection_reason)
  select null, s.id, 'https://example.invalid/dpg/' || s.id || '/' || x, 'dpg_cdn', 'dpg_existing',
         case when x = 1 then 'photo' when x = 2 then 'technical' else 'description' end,
         case when x <= 2 then 'candidate' else 'excluded' end,
         case when x = 3 then 'showroom_hold_for_review' when x = 4 then 'shared_banner' when x >= 5 then 'showroom_hold_for_review' else null end
  from dpg_catalog.sku s cross join generate_series(1, 8) x;
  insert into dpg_catalog.exception (kind, subject, detail)
  select (array['code_conflict','placeholder_only','ambiguous_code','price_conflict','unassigned_type','duplicate_legacy'])[1 + (g % 6)], 'SYN:' || g, '{}'::jsonb from generate_series(1, 220) g;
  insert into dpg_catalog.import_batch (label, input_sha256) values ('syn official TOTO', md5('1')), ('syn official INAX', md5('2')), ('syn legacy merge', md5('3'));
  insert into dpg_catalog.change_log (batch_id, table_name, row_pk, op, before)
  select (select min(id) from dpg_catalog.import_batch) + (g % 3), 'sku', jsonb_build_object('id', g), 'insert', null from generate_series(1, 25000) g;
  insert into dpg_catalog.eligibility_exception (sku_id, permits, reviewer, reason, evidence_url)
  select s.id, array['list', 'quote'], 'rehearsal', 'synthetic D12 exception', 'https://example.invalid/evidence' from dpg_catalog.sku s where s.id % 40 = 1;
  rep := rep || jsonb_build_object('load_ms', round((extract(epoch from clock_timestamp() - t) * 1000)::numeric, 0));

  t := clock_timestamp();
  analyze dpg_catalog.product; analyze dpg_catalog.sku; analyze dpg_catalog.code; analyze dpg_catalog.price; analyze dpg_catalog.media; analyze dpg_catalog.eligibility_exception; analyze dpg_catalog.legacy_link;
  rep := rep || jsonb_build_object('analyze_ms', round((extract(epoch from clock_timestamp() - t) * 1000)::numeric, 0));

  rep := rep || (select jsonb_build_object('rows', jsonb_build_object('product', (select count(*) from dpg_catalog.product), 'sku', (select count(*) from dpg_catalog.sku), 'code', (select count(*) from dpg_catalog.code),
    'price', (select count(*) from dpg_catalog.price), 'media', (select count(*) from dpg_catalog.media), 'change_log', (select count(*) from dpg_catalog.change_log),
    'can_list', (select count(*) from dpg_catalog.sku_eligibility where can_list), 'public_card', (select count(*) from dpg_catalog.public_card), 'public_option', (select count(*) from dpg_catalog.public_option)),
    'schema_bytes', (select sum(pg_total_relation_size(c.oid)) from pg_class c where c.relnamespace = 'dpg_catalog'::regnamespace and c.relkind = 'r')));

  -- timings as the owner (best of three), then as the read-only role through the public views only
  for k in select jsonb_object_keys(qs) loop
    best := null;
    for i in 1..per loop
      t := clock_timestamp();
      for r in execute (qs ->> k) loop null; end loop;
      ms := extract(epoch from clock_timestamp() - t) * 1000;
      best := least(coalesce(best, ms), ms);
    end loop;
    rep := rep || jsonb_build_object('ms_' || k, round(best, 1));
  end loop;

  grant dpg_catalog_ro to current_user;
  set local role dpg_catalog_ro;
  for k in select unnest(array['public_option_count', 'public_card_page', 'exact_code_lookup', 'same_option_filter_count_price']) loop
    t := clock_timestamp();
    for r in execute (qs ->> k) loop null; end loop;
    rep := rep || jsonb_build_object('ro_ms_' || k, round((extract(epoch from clock_timestamp() - t) * 1000)::numeric, 1));
  end loop;
  begin
    perform count(*) from dpg_catalog.sku;
  exception when insufficient_privilege then denied := true;
  end;
  rep := rep || jsonb_build_object('ro_table_denied', denied);
  denied := false;
  begin
    perform count(*) from dpg_catalog.sku_readiness;
  exception when insufficient_privilege then denied := true;
  end;
  rep := rep || jsonb_build_object('ro_admin_view_denied', denied);
  reset role;

  raise exception 'SCALE_REHEARSAL_REPORT %', rep::text;
end
$rehearsal$;
