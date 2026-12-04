-- CA-DI02 #647 · 08a finish/colour/configuration readiness (Product↔SKU, option labels, colour_finish values, code suffixes). READ-ONLY, TEST only.
-- Current sanitary Products, non-archived SKUs. sfx = trailing #XXX (TOTO) or /XXX code segment; TOTO '/T…' segments are set components, not finishes.
WITH ps AS (
  SELECT p.id product_id, p.brand, p.type48, p.kind, s.id sku_id, s.mfr_code, s.option_label, s.is_option, s.status,
    EXISTS (SELECT 1 FROM dpg_catalog.public_option o WHERE o.sku_id=s.id) pub_opt,
    EXISTS (SELECT 1 FROM dpg_catalog.public_card c WHERE c.product_id=p.id) pub_card,
    (SELECT pr.price FROM dpg_catalog.price pr WHERE pr.sku_id=s.id AND pr.status='valid' LIMIT 1) price,
    EXISTS (SELECT 1 FROM dpg_catalog.attribute_value v WHERE v.sku_id=s.id AND v.attribute_key='color_finish' AND v.state='known') has_cf,
    EXISTS (SELECT 1 FROM dpg_catalog.media m WHERE m.sku_id=s.id AND m.status IN ('selected','candidate') AND m.role IN ('photo','option')) sku_media,
    substring(s.mfr_code from '([#/][A-Z0-9]+)$') sfx
  FROM dpg_catalog.product p JOIN dpg_catalog.sku s ON s.product_id=p.id
  WHERE p.lifecycle='current' AND p.type48 IS DISTINCT FROM 'OUT_OF_SCOPE_KITCHEN' AND s.status<>'archived'
), pr AS (
  SELECT product_id, brand, coalesce(type48,'(untyped)') t, kind, count(*) n_sku, count(*) FILTER (WHERE pub_opt) n_pub, bool_or(pub_card) pub_card,
    count(*) FILTER (WHERE option_label IS NOT NULL AND btrim(option_label)<>'') n_label, count(DISTINCT lower(btrim(option_label))) n_label_distinct,
    count(*) FILTER (WHERE is_option) n_is_option, count(*) FILTER (WHERE has_cf) n_cf, count(*) FILTER (WHERE sku_media) n_sku_media,
    count(*) FILTER (WHERE price IS NOT NULL) n_priced, min(price) pmin, max(price) pmax, count(DISTINCT sfx) n_sfx,
    count(*) FILTER (WHERE status='held' AND pub_card) n_held_on_pub
  FROM ps GROUP BY 1,2,3,4
)
SELECT jsonb_build_object(
 'products_by_sku_count', (SELECT jsonb_object_agg(k,n) FROM (SELECT brand||'|'||CASE WHEN n_sku=1 THEN '1' WHEN n_sku=2 THEN '2' WHEN n_sku<=4 THEN '3-4' ELSE '5+' END k, count(*) n FROM pr GROUP BY 1) q),
 'multi_sku_products_by_type', (SELECT jsonb_object_agg(k,n) FROM (SELECT t||'|'||brand k, count(*) n FROM pr WHERE n_sku>1 GROUP BY 1) q),
 'public_cards_multi_option', (SELECT jsonb_build_object('cards', count(*), 'options', sum(n_pub), 'all_labelled', count(*) FILTER (WHERE n_label>=n_sku), 'labels_distinct', count(*) FILTER (WHERE n_label_distinct>=n_pub), 'all_is_option', count(*) FILTER (WHERE n_is_option>=n_sku),
     'all_color_finish', count(*) FILTER (WHERE n_cf>=n_sku), 'any_color_finish', count(*) FILTER (WHERE n_cf>0), 'all_sku_media', count(*) FILTER (WHERE n_sku_media>=n_sku), 'any_sku_media', count(*) FILTER (WHERE n_sku_media>0),
     'all_priced', count(*) FILTER (WHERE n_priced>=n_sku), 'price_differs', count(*) FILTER (WHERE pmax>pmin), 'suffix_distinct_per_option', count(*) FILTER (WHERE n_sfx>=n_sku), 'by_brand', jsonb_object_agg(DISTINCT brand, 0))
   FROM pr WHERE pub_card AND n_pub>1),
 'public_cards_multi_by_brand_type', (SELECT jsonb_object_agg(k,n) FROM (SELECT t||'|'||brand k, count(*) n FROM pr WHERE pub_card AND n_pub>1 GROUP BY 1) q),
 'held_skus_on_public_cards', (SELECT sum(n_held_on_pub) FROM pr),
 'sku_label_coverage', (SELECT jsonb_object_agg(k,n) FROM (SELECT brand||'|multi='||(n_sku>1)::text k, sum(n_label)||'/'||sum(n_sku) n FROM pr GROUP BY 1) q),
 'top_option_labels', (SELECT jsonb_object_agg(k,n) FROM (SELECT brand||'|'||left(lower(btrim(option_label)),40) k, count(*) n, row_number() OVER (PARTITION BY brand ORDER BY count(*) DESC) rn FROM ps WHERE option_label IS NOT NULL GROUP BY brand, left(lower(btrim(option_label)),40)) q WHERE rn<=25),
 'top_code_suffixes', (SELECT jsonb_object_agg(k,n) FROM (SELECT brand||'|'||sfx k, count(*) n, row_number() OVER (PARTITION BY brand ORDER BY count(*) DESC) rn FROM ps WHERE sfx IS NOT NULL GROUP BY brand, sfx) q WHERE rn<=25),
 'color_finish_values_sku', (SELECT jsonb_object_agg(k,n) FROM (SELECT left(lower(btrim(v.value_text)),40) k, count(*) n FROM dpg_catalog.attribute_value v WHERE v.attribute_key='color_finish' AND v.state='known' GROUP BY 1 ORDER BY 2 DESC LIMIT 30) q),
 'digest_md5', (SELECT md5(string_agg(product_id||':'||n_sku||':'||n_pub||':'||n_label||':'||n_cf, ',' ORDER BY product_id)) FROM pr)
) AS finish_config;
