-- #670 B1: public read of verified sibling SKUs (cross-Product selector). TEST only.
-- Same pattern as read_public_sale_skus: STABLE SECURITY DEFINER, fixed search_path, EXECUTE only for dpg_catalog_ro, no table grant.
-- For each input SKU: its anchor (the `to` side of a verified configuration_of, or itself) and every sibling of that anchor, restricted to
-- SKUs that have a PDP (listable public option, or information-only display option). Includes the input SKU. A SKU without relations returns only itself.
CREATE OR REPLACE FUNCTION dpg_catalog.read_public_variants(sku_ids bigint[])
RETURNS TABLE(sku_id bigint, sibling_sku_id bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog'
AS $function$
WITH inp AS (SELECT DISTINCT unnest(sku_ids) AS s),
rel AS MATERIALIZED (
  SELECT r.from_sku_id AS a, r.to_sku_id AS b FROM dpg_catalog.relation r
  WHERE r.kind = 'configuration_of' AND r.state = 'verified' AND r.from_sku_id IS NOT NULL AND r.to_sku_id IS NOT NULL
), anc AS (
  SELECT i.s, coalesce((SELECT r.b FROM rel r WHERE r.a = i.s LIMIT 1), i.s) AS anchor FROM inp i
), sib AS (
  SELECT s, anchor AS sibling FROM anc
  UNION SELECT anc.s, r.a FROM anc JOIN rel r ON r.b = anc.anchor
)
SELECT sib.s, sib.sibling FROM sib
WHERE EXISTS (SELECT 1 FROM dpg_catalog.public_option o WHERE o.sku_id = sib.sibling AND o.market = 'VN')
   OR EXISTS (SELECT 1 FROM dpg_catalog.public_display_option d WHERE d.sku_id = sib.sibling)
$function$;
REVOKE ALL ON FUNCTION dpg_catalog.read_public_variants(bigint[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION dpg_catalog.read_public_variants(bigint[]) TO dpg_catalog_ro;
