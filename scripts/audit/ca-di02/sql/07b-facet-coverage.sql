-- CA-DI02 #647 · 07b attribute coverage per type48 and scope. READ-ONLY, TEST only.
-- scope public = SKUs in public_option (Products with a public Card); scope current = current typed sanitary SKUs not archived.
-- coverage[scope|type|key] = [products with a known value, SKUs with a known value, distinct values, top-6 values by Product count].
-- Values are lower-cased, trimmed and cut to 48 chars for cardinality only. Facet counts in the design are distinct Products.
WITH sc AS (
  SELECT 'public' scope, o.sku_id, o.product_id, o.type48 FROM dpg_catalog.public_option o
  UNION ALL
  SELECT 'current', s.id, p.id, p.type48 FROM dpg_catalog.sku s JOIN dpg_catalog.product p ON p.id=s.product_id
  WHERE p.lifecycle='current' AND p.type48 IS NOT NULL AND p.type48<>'OUT_OF_SCOPE_KITCHEN' AND s.status<>'archived'
), den AS (SELECT scope, type48, count(DISTINCT product_id) products, count(*) skus FROM sc GROUP BY 1,2),
v AS (
  SELECT sc.scope, sc.type48, sc.product_id, sc.sku_id, a.attribute_key k,
    left(lower(btrim(coalesce(a.value_text, a.value_num::text, a.value_json::text))),48) val
  FROM sc JOIN dpg_catalog.attribute_value a ON a.state='known' AND (a.sku_id=sc.sku_id OR (a.sku_id IS NULL AND a.product_id=sc.product_id))
), agg AS (
  SELECT scope, type48, k, count(DISTINCT product_id) prod_known, count(DISTINCT sku_id) sku_known, count(DISTINCT val) card FROM v GROUP BY 1,2,3
), top AS (
  SELECT scope, type48, k, jsonb_object_agg(val, n) tv FROM (
    SELECT scope, type48, k, val, count(DISTINCT product_id) n, row_number() OVER (PARTITION BY scope,type48,k ORDER BY count(DISTINCT product_id) DESC, val) rn
    FROM v GROUP BY 1,2,3,4) q WHERE rn<=6 GROUP BY 1,2,3
)
SELECT jsonb_build_object(
  'denominators', (SELECT jsonb_object_agg(scope||'|'||type48, jsonb_build_array(products, skus)) FROM den),
  'coverage', (SELECT jsonb_object_agg(a.scope||'|'||a.type48||'|'||a.k, jsonb_build_array(a.prod_known, a.sku_known, a.card, t.tv)) FROM agg a JOIN top t USING (scope,type48,k) WHERE a.scope='public' OR a.type48 NOT LIKE 'T10%'),
  'digest_md5', (SELECT md5(string_agg(scope||type48||k||prod_known||':'||card, ',' ORDER BY scope,type48,k)) FROM agg)
) AS facet_coverage;
