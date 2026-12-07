-- #670 PDP latency (Owner-approved 7497030491): the PDP's exact-code lookup reads the code table first, then only those options of
-- public_option (21 ms instead of 366 ms on TEST: the view join made the planner evaluate every public option before filtering by code).
-- Same result as public_code_lookup (verified on 2,000 codes, 0 differences). EXECUTE for the public reader only.
CREATE FUNCTION dpg_catalog.read_public_code_matches(p_code text) RETURNS TABLE(sku_id bigint, product_id bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog' AS $f$
  SELECT DISTINCT o.sku_id, o.product_id FROM dpg_catalog.public_option o
  WHERE o.sku_id = ANY (ARRAY(SELECT k.sku_id FROM dpg_catalog.code k WHERE k.market = 'VN' AND k.code_key = p_code))
  ORDER BY o.sku_id LIMIT 12
$f$;
REVOKE ALL ON FUNCTION dpg_catalog.read_public_code_matches(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION dpg_catalog.read_public_code_matches(text) TO dpg_catalog_ro;
