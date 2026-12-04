-- TEST representative Listing query. Parameters:
-- $1 sanitary type, $2 allowed brands (empty = both), $3/$4 inclusive price
-- endpoints (NULL = no filter), $5 selected facet values as JSON object.
-- Use the existing exact public SKU relation. Never expose raw facts/evidence.
WITH type_options AS (
  SELECT o.sku_id,o.product_id,o.brand,o.price
  FROM dpg_catalog.public_option o
  WHERE o.type48 = $1
), options AS (
  SELECT o.sku_id,o.product_id
  FROM type_options o
  WHERE (cardinality($2::text[]) = 0 OR o.brand = ANY($2::text[]))
    AND ($3::numeric IS NULL OR o.price >= $3)
    AND ($4::numeric IS NULL OR o.price <= $4)
), facts AS (
  SELECT DISTINCT o.sku_id,o.product_id,a.attribute_key,
    CASE WHEN a.value_text IS NOT NULL THEN a.value_text ELSE a.value_num::text END AS value
  FROM type_options o JOIN dpg_catalog.attribute_effective a ON a.sku_id=o.sku_id
  JOIN dpg_catalog.attribute_required d
    ON d.type48=$1 AND d.attribute_key=a.attribute_key AND d.scope='sku'
  JOIN dpg_catalog.attribute_def def ON def.key=a.attribute_key AND def.filterable
  WHERE a.state='known' AND (a.value_text IS NOT NULL OR a.value_num IS NOT NULL)
), supported AS (
  SELECT attribute_key FROM facts GROUP BY attribute_key HAVING count(DISTINCT value) >= 2
), selections AS (
  SELECT j.key AS attribute_key, j.value AS allowed
  FROM jsonb_each($5::jsonb) j
  WHERE jsonb_array_length(j.value)>0
), missing AS (
  SELECT o.sku_id,s.attribute_key FROM options o CROSS JOIN selections s
  WHERE NOT EXISTS (
    SELECT 1 FROM facts f WHERE f.sku_id=o.sku_id AND f.attribute_key=s.attribute_key AND s.allowed ? f.value
  )
),
facet_values AS (
  SELECT DISTINCT f.attribute_key,f.value FROM facts f JOIN supported s USING (attribute_key)
), facet_counts AS (
  SELECT f.attribute_key,f.value,
    count(DISTINCT f.product_id) FILTER (WHERE NOT EXISTS (
      SELECT 1 FROM missing m WHERE m.sku_id=f.sku_id
    ))::int AS cards,
    count(DISTINCT f.product_id) FILTER (WHERE NOT EXISTS (
      SELECT 1 FROM missing m WHERE m.sku_id=f.sku_id AND m.attribute_key<>f.attribute_key
    ))::int AS prospective_cards
  FROM facts f JOIN supported s USING (attribute_key) JOIN options o USING (sku_id)
  GROUP BY f.attribute_key,f.value
),
facet_display AS (
  SELECT v.attribute_key,v.value,coalesce(c.cards,0) AS cards,
    coalesce(c.prospective_cards,0) AS prospective_cards,s.allowed ? v.value IS TRUE AS selected
  FROM facet_values v LEFT JOIN facet_counts c USING (attribute_key,value)
  LEFT JOIN selections s USING (attribute_key)
)
SELECT
  (SELECT count(DISTINCT o.product_id)::int FROM options o WHERE NOT EXISTS
    (SELECT 1 FROM missing m WHERE m.sku_id=o.sku_id)) AS matching_cards,
  coalesce((SELECT jsonb_agg(to_jsonb(c) ORDER BY c.attribute_key,c.value) FROM facet_display c), '[]'::jsonb) AS facets;
