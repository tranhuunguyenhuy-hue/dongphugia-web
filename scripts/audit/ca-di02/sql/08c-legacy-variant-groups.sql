-- CA-DI02 #647 · 08c legacy DPG variant groups and colour links for TOTO+INAX. READ-ONLY, Production dpg_app. Aggregates only.
-- Legacy groups mix configuration/seat/size variants with colour; only official finish/colour may share a Card (UPC-D16).
WITH b AS (SELECT id, name FROM dpg_app.brands WHERE upper(name) IN ('TOTO','INAX')),
p AS (SELECT p.*, b.name brand FROM dpg_app.products p JOIN b ON b.id=p.brand_id)
SELECT jsonb_build_object(
 'products', (SELECT count(*) FROM p),
 'with_variant_group_id', (SELECT jsonb_object_agg(brand, n) FROM (SELECT brand, count(*) n FROM p WHERE variant_group_id IS NOT NULL GROUP BY 1) q),
 'groups', (SELECT jsonb_object_agg(brand, n) FROM (SELECT brand, count(DISTINCT variant_group_id) n FROM p WHERE variant_group_id IS NOT NULL GROUP BY 1) q),
 'group_size', (SELECT jsonb_object_agg(k, n) FROM (SELECT CASE WHEN c=1 THEN '1' WHEN c=2 THEN '2' WHEN c<=4 THEN '3-4' ELSE '5+' END k, count(*) n FROM (SELECT variant_group_id, count(*) c FROM p WHERE variant_group_id IS NOT NULL GROUP BY 1) q GROUP BY 1) q2),
 'variant_type', (SELECT jsonb_object_agg(k, n) FROM (SELECT coalesce(g.variant_type,'∅')||'|'||coalesce(g.source,'∅')||'|'||coalesce(g.confidence,'∅') k, count(DISTINCT g.id) n FROM dpg_app.product_variant_groups g JOIN p ON p.variant_group_id=g.id GROUP BY 1) q),
 'axes_keys', (SELECT jsonb_object_agg(k, n) FROM (SELECT ax k, count(DISTINCT g.id) n FROM dpg_app.product_variant_groups g JOIN p ON p.variant_group_id=g.id CROSS JOIN LATERAL jsonb_object_keys(CASE WHEN jsonb_typeof(g.axes)='object' THEN g.axes ELSE '{}'::jsonb END) ax GROUP BY 1) q),
 'variant_label_top', (SELECT jsonb_object_agg(k, n) FROM (SELECT lower(variant_label) k, count(*) n FROM p WHERE variant_label IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 20) q),
 'color_id_by_brand', (SELECT jsonb_object_agg(brand, n) FROM (SELECT brand, count(*) n FROM p WHERE color_id IS NOT NULL GROUP BY 1) q)
) legacy_variants;
