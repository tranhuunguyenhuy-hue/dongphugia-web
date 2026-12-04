-- CA-DI02 #647 · 11 facet contract simulation on public Cards (distinct Product counts; OR within a facet, AND across facets).
-- READ-ONLY, TEST only. shower_function is split into temperature (sf_temp) and mount (sf_mount) parts. pair_grid_cells_zero = [value pairs, pairs with 0 Products].
WITH v AS (
  SELECT o.type48, o.product_id, a.attribute_key k, lower(btrim(coalesce(a.value_text, a.value_num::text))) val
  FROM dpg_catalog.public_option o JOIN dpg_catalog.attribute_value a ON a.state='known' AND a.sku_id=o.sku_id
  WHERE (o.type48='T01' AND a.attribute_key IN ('install_form','rough_in_mm')) OR (o.type48='T03.01' AND a.attribute_key='mounting')
     OR (o.type48 IN ('T04.02','T04.03','T04.04') AND a.attribute_key='shower_function') OR (o.type48='T04.01' AND a.attribute_key='water_type') OR (o.type48='T02' AND a.attribute_key='seat_kind')
), f AS (
  SELECT DISTINCT v.type48, v.product_id, CASE WHEN v.k='shower_function' THEN CASE WHEN btrim(x) IN ('nóng lạnh','lạnh','nhiệt độ') THEN 'sf_temp' ELSE 'sf_mount' END ELSE v.k END k, btrim(x) val
  FROM v CROSS JOIN LATERAL unnest(CASE WHEN v.k='shower_function' THEN string_to_array(v.val,';') ELSE ARRAY[v.val] END) x
), pairs AS (
  SELECT a.type48, a.k||'='||a.val x, b.k||'='||b.val y, count(DISTINCT a.product_id) n
  FROM f a JOIN f b ON a.type48=b.type48 AND a.product_id=b.product_id AND a.k<b.k GROUP BY 1,2,3
), vals AS (SELECT type48, k, val, count(DISTINCT product_id) n FROM f GROUP BY 1,2,3),
grid AS (SELECT a.type48, a.k||'='||a.val x, b.k||'='||b.val y FROM vals a JOIN vals b ON a.type48=b.type48 AND a.k<b.k)
SELECT jsonb_build_object(
 'facet_values_products', (SELECT jsonb_object_agg(type48||'|'||k||'='||val, n) FROM vals),
 'pair_grid_cells_zero', (SELECT jsonb_object_agg(type48, jsonb_build_array(cells, zero)) FROM (SELECT g.type48, count(*) cells, count(*) FILTER (WHERE p.n IS NULL) zero FROM grid g LEFT JOIN pairs p USING (type48, x, y) GROUP BY 1) q),
 'pair_counts', (SELECT jsonb_object_agg(type48||'|'||x||' & '||y, n) FROM pairs),
 'or_within_T01_install_1k_or_2k', (SELECT count(DISTINCT product_id) FROM f WHERE type48='T01' AND k='install_form' AND val IN ('mot_khoi','hai_khoi')),
 'and_across_T01_1k_or_2k_and_305', (SELECT count(*) FROM (SELECT product_id FROM f WHERE type48='T01' GROUP BY 1 HAVING bool_or(k='install_form' AND val IN ('mot_khoi','hai_khoi')) AND bool_or(k='rough_in_mm' AND val='305')) q),
 'digest_md5', (SELECT md5(string_agg(type48||k||val||n, ',' ORDER BY type48,k,val)) FROM vals)
) AS facet_simulation;
