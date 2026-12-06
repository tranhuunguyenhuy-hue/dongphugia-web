CREATE FUNCTION dpg_catalog.read_public_facets(types text[])
RETURNS TABLE (sku_id bigint, type48 text, attribute_key text, label_vi text, value_type text, unit text, value text, value_label text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $facet$
WITH eligible AS MATERIALIZED (
  SELECT sku_id, product_id, type48 FROM dpg_catalog.sku_eligibility
  WHERE type48 = ANY(types) AND can_list AND market = 'VN'
), definitions AS MATERIALIZED (
  SELECT r.type48, d.key, d.scope, d.label_vi, d.value_type, d.unit, d.enum_values
  FROM dpg_catalog.attribute_required r
  JOIN dpg_catalog.attribute_def d ON d.key = r.attribute_key
  WHERE r.type48 = ANY(types) AND d.filterable AND d.value_type IN ('number', 'enum')
)
SELECT e.sku_id, e.type48, d.key AS attribute_key, d.label_vi, d.value_type, d.unit,
       CASE WHEN d.value_type = 'number' THEN a.value_num::text ELSE a.value_text END AS value,
       CASE WHEN d.value_type = 'number' THEN a.value_num::text ELSE choice.label_vi END AS value_label
FROM eligible e
JOIN definitions d USING (type48)
JOIN LATERAL (
  SELECT v.* FROM (
    SELECT id, source, state, value_text, value_num, value_unit
    FROM dpg_catalog.attribute_value
    WHERE d.scope = 'sku' AND sku_id = e.sku_id AND attribute_key = d.key
    UNION ALL
    SELECT id, source, state, value_text, value_num, value_unit
    FROM dpg_catalog.attribute_value
    WHERE d.scope = 'card' AND product_id = e.product_id AND attribute_key = d.key
  ) v
  ORDER BY (v.state = 'unknown'),
    CASE v.source WHEN 'official_pdf' THEN 1 WHEN 'official_page' THEN 2 WHEN 'editorial_verified' THEN 3 ELSE 4 END, v.id
  LIMIT 1
) a ON a.state = 'known'
LEFT JOIN LATERAL (
  SELECT item->>'label_vi' AS label_vi
  FROM jsonb_array_elements(d.enum_values) item
  WHERE item->>'value' = a.value_text
  LIMIT 1
) choice ON d.value_type = 'enum'
WHERE (d.value_type = 'number' AND a.value_num IS NOT NULL AND a.value_unit IS NOT DISTINCT FROM d.unit)
   OR (d.value_type = 'enum' AND choice.label_vi IS NOT NULL);
$facet$;
REVOKE ALL ON FUNCTION dpg_catalog.read_public_facets(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION dpg_catalog.read_public_facets(text[]) TO dpg_catalog_ro;
