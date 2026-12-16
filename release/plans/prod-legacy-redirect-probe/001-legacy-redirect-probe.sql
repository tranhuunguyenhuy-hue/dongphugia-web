-- #696 C: targeted SKU probe for legacy redirects. Same signature, return type, STABLE, SECURITY DEFINER, search_path, 200-slug cap
-- and output multiplicity as the current definition; it resolves the requested slugs to SKU ids first and probes the two public
-- views only for those ids (the current body evaluates both views for the whole catalogue on every call). CREATE OR REPLACE keeps
-- the owner (postgres) and the EXECUTE ACL (postgres, dpg_catalog_ro). No table, row, grant or other object is touched.
CREATE OR REPLACE FUNCTION dpg_catalog.read_public_legacy_redirect(slugs text[])
 RETURNS TABLE(legacy_slug text, mfr_code text, state text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
WITH l AS MATERIALIZED (
  SELECT l.legacy_slug, l.sku_id, s.status
  FROM dpg_catalog.legacy_link l JOIN dpg_catalog.sku s ON s.id = l.sku_id
  WHERE l.legacy_slug = ANY(slugs[1:200]) AND l.match IN ('exact', 'adapter_rule')),
o AS MATERIALIZED (
  SELECT o.sku_id, o.mfr_code FROM dpg_catalog.public_option o
  WHERE o.sku_id = ANY(ARRAY(SELECT l.sku_id FROM l)) AND o.market = 'VN'),
d AS MATERIALIZED (
  SELECT d.sku_id, d.mfr_code FROM dpg_catalog.public_display_option d
  WHERE d.sku_id = ANY(ARRAY(SELECT l.sku_id FROM l)))
SELECT l.legacy_slug, coalesce(o.mfr_code, d.mfr_code),
       CASE WHEN o.sku_id IS NOT NULL OR d.sku_id IS NOT NULL THEN 'public' WHEN l.status = 'archived' THEN 'retired' ELSE 'held' END
FROM l LEFT JOIN o ON o.sku_id = l.sku_id LEFT JOIN d ON d.sku_id = l.sku_id
$function$;
