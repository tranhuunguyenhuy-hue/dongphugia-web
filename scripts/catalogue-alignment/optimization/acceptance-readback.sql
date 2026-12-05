-- #647 TEST readback. Set the psql variable ca647_type_codes to the approved
-- comma-separated type codes from taxonomy-48.mjs. Returns aggregates only.
WITH types AS (
  SELECT unnest(string_to_array(:'ca647_type_codes', ',')) AS type48
), brands(brand) AS (VALUES ('INAX'), ('TOTO')),
products AS (
  SELECT brand,type48,count(*) FILTER (WHERE lifecycle='current') AS current_products,
    count(*) FILTER (WHERE lifecycle='archived') AS archived_products
  FROM dpg_catalog.product WHERE type48 IS DISTINCT FROM 'OUT_OF_SCOPE_KITCHEN' GROUP BY 1,2
), skus AS (
  SELECT p.brand,p.type48,
    count(*) FILTER (WHERE p.lifecycle='current' AND s.status='active') AS current_active_skus,
    count(*) FILTER (WHERE p.lifecycle='current' AND s.status='held') AS current_held_skus
  FROM dpg_catalog.product p JOIN dpg_catalog.sku s ON s.product_id=p.id
  WHERE p.type48 IS DISTINCT FROM 'OUT_OF_SCOPE_KITCHEN' GROUP BY 1,2
), eligible AS (
  SELECT o.brand,o.type48,count(DISTINCT o.product_id) AS cards,count(*) AS options,
    count(*) FILTER (WHERE o.can_buy) AS buyable,
    count(*) FILTER (WHERE o.can_quote AND NOT o.can_buy) AS quote_only,
    count(DISTINCT o.product_id) FILTER (WHERE c.option_count>1) AS multi_option_cards,
    count(*) FILTER (WHERE c.option_count>1 AND nullif(btrim(o.option_label),'') IS NOT NULL) AS labelled_multi_options
  FROM dpg_catalog.public_option o JOIN dpg_catalog.public_card c ON c.product_id=o.product_id GROUP BY 1,2
), facet_axes AS (
  SELECT r.type48,r.attribute_key
  FROM dpg_catalog.attribute_required r JOIN dpg_catalog.attribute_def d ON d.key=r.attribute_key
  WHERE r.scope='sku' AND d.filterable AND r.attribute_key IN (
    'water_temperature','faucet_control','shower_installation','toilet_outlet_form','toilet_seat_kind',
    'faucet_mounting','faucet_hole_count','showerhead_shape','bath_function'
  )
), facets AS (
  SELECT a.type48,a.attribute_key,coalesce(b.brand,'ALL') AS brand,
    count(DISTINCT o.sku_id) AS public_options,count(DISTINCT o.product_id) AS public_cards,
    count(DISTINCT v.sku_id) AS known_options,
    count(DISTINCT o.product_id) FILTER (WHERE v.sku_id IS NOT NULL) AS known_cards,
    count(DISTINCT coalesce(v.value_text,v.value_num::text)) AS distinct_values
  FROM facet_axes a CROSS JOIN brands b
  LEFT JOIN dpg_catalog.public_option o ON o.type48=a.type48 AND o.brand=b.brand
  LEFT JOIN dpg_catalog.attribute_effective v ON v.sku_id=o.sku_id AND v.attribute_key=a.attribute_key
    AND v.state='known' AND coalesce(v.value_text,v.value_num::text) IS NOT NULL
  GROUP BY GROUPING SETS ((a.type48,a.attribute_key,b.brand),(a.type48,a.attribute_key))
), coverage AS (
  SELECT t.type48,b.brand,coalesce(p.current_products,0) AS current_products,
    coalesce(p.archived_products,0) AS archived_products,coalesce(s.current_active_skus,0) AS current_active_skus,
    coalesce(s.current_held_skus,0) AS current_held_skus,coalesce(e.cards,0) AS cards,coalesce(e.options,0) AS options,
    coalesce(e.buyable,0) AS buyable,coalesce(e.quote_only,0) AS quote_only,
    coalesce(e.multi_option_cards,0) AS multi_option_cards,coalesce(e.labelled_multi_options,0) AS labelled_multi_options
  FROM types t CROSS JOIN brands b
  LEFT JOIN products p ON p.type48=t.type48 AND p.brand=b.brand
  LEFT JOIN skus s ON s.type48=t.type48 AND s.brand=b.brand
  LEFT JOIN eligible e ON e.type48=t.type48 AND e.brand=b.brand
)
SELECT jsonb_build_object(
  'captured_at',transaction_timestamp(),
  'batch',(SELECT max(id) FROM dpg_catalog.import_batch WHERE state='applied'),
  'change_log_max',(SELECT max(id) FROM dpg_catalog.change_log),
  'original_type_total',(SELECT count(*) FROM types),
  'sanitary_products',(SELECT count(*) FROM dpg_catalog.product WHERE type48 IS DISTINCT FROM 'OUT_OF_SCOPE_KITCHEN'),
  'sanitary_current_products',(SELECT count(*) FROM dpg_catalog.product WHERE type48 IS DISTINCT FROM 'OUT_OF_SCOPE_KITCHEN' AND lifecycle='current'),
  'sanitary_skus',(SELECT count(*) FROM dpg_catalog.sku s JOIN dpg_catalog.product p ON p.id=s.product_id WHERE p.type48 IS DISTINCT FROM 'OUT_OF_SCOPE_KITCHEN'),
  'out_of_scope_kitchen_skus',(SELECT count(*) FROM dpg_catalog.sku s JOIN dpg_catalog.product p ON p.id=s.product_id WHERE p.type48='OUT_OF_SCOPE_KITCHEN'),
  'current_untyped_by_brand',(SELECT jsonb_object_agg(brand,current_products) FROM products WHERE type48 IS NULL),
  'observed_types',(SELECT count(DISTINCT type48) FROM products),
  'public_types',(SELECT count(DISTINCT type48) FROM eligible),
  'public_groups',(SELECT count(DISTINCT split_part(type48,'.',1)) FROM eligible),
  'public_cards',(SELECT sum(cards) FROM eligible),
  'public_options',(SELECT sum(options) FROM eligible),
  'buyable',(SELECT sum(buyable) FROM eligible),
  'quote_only',(SELECT sum(quote_only) FROM eligible),
  'attribute_values',(SELECT count(*) FROM dpg_catalog.attribute_value),
  'attribute_definitions',(SELECT count(*) FROM dpg_catalog.attribute_def),
  'filterable_definitions',(SELECT count(*) FROM dpg_catalog.attribute_def WHERE filterable),
  'held_option_leakage',(SELECT count(*) FROM dpg_catalog.public_option o JOIN dpg_catalog.sku s ON s.id=o.sku_id WHERE s.status='held'),
  'open_conflict_code_leakage',(SELECT count(*) FROM dpg_catalog.public_code_lookup l JOIN dpg_catalog.code_conflict c
    ON c.brand=l.brand AND c.market=l.market AND c.code_key=l.code_key AND c.state='open'),
  'buyable_without_price',(SELECT count(*) FROM dpg_catalog.public_option WHERE can_buy AND (price IS NULL OR price<=0)),
  'configuration_relations',(SELECT count(*) FROM dpg_catalog.relation WHERE kind='configuration_of' AND state='verified'),
  'configuration_relations_unavailable',(SELECT count(*) FROM dpg_catalog.relation r
    LEFT JOIN dpg_catalog.public_option f ON f.sku_id=r.from_sku_id
    LEFT JOIN dpg_catalog.public_option t ON t.sku_id=r.to_sku_id
    WHERE r.kind='configuration_of' AND r.state='verified'
      AND (f.sku_id IS NULL OR t.sku_id IS NULL OR f.product_id=t.product_id OR f.brand<>t.brand OR f.type48<>t.type48)),
  'invariants',jsonb_build_object(
    'product_identity',(SELECT md5(string_agg((to_jsonb(p)-'type48'-'kind'-'display_name'-'updated_at')::text,E'\n' ORDER BY id)) FROM dpg_catalog.product p),
    'sku_identity',(SELECT md5(string_agg((to_jsonb(s)-'status'-'option_label'-'updated_at')::text,E'\n' ORDER BY id)) FROM dpg_catalog.sku s),
    'code',(SELECT md5(string_agg(to_jsonb(c)::text,E'\n' ORDER BY brand,market,code_key,to_jsonb(c)::text)) FROM dpg_catalog.code c),
    'legacy_link',(SELECT md5(string_agg(to_jsonb(l)::text,E'\n' ORDER BY sku_id,legacy_product_id)) FROM dpg_catalog.legacy_link l),
    'price',(SELECT md5(string_agg(to_jsonb(p)::text,E'\n' ORDER BY sku_id)) FROM dpg_catalog.price p),
    'voucher',(SELECT md5(string_agg(to_jsonb(v)::text,E'\n' ORDER BY id)) FROM dpg_catalog.voucher v),
    'media',(SELECT md5(string_agg(to_jsonb(m)::text,E'\n' ORDER BY id)) FROM dpg_catalog.media m),
    'source_document',(SELECT md5(string_agg(to_jsonb(s)::text,E'\n' ORDER BY id)) FROM dpg_catalog.source_document s)
  ),
  'coverage',(SELECT jsonb_agg(to_jsonb(c) ORDER BY type48,brand) FROM coverage c),
  'facets',coalesce((SELECT jsonb_agg(to_jsonb(f) ORDER BY type48,attribute_key,brand) FROM facets f),'[]'::jsonb)
) AS acceptance;
