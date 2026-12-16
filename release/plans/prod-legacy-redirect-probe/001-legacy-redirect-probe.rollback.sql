-- #696 C rollback: restores the exact current definition (function body byte-identical, prosrc md5 e30709b3560d681343b541e4715aefa9;
-- pg_get_functiondef md5 a2d5e8292734ef3ebc3dc0926e001753 on TEST and Production). The lane then re-runs the precheck, which must pass.
CREATE OR REPLACE FUNCTION dpg_catalog.read_public_legacy_redirect(slugs text[])
 RETURNS TABLE(legacy_slug text, mfr_code text, state text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
SELECT l.legacy_slug, coalesce(o.mfr_code, d.mfr_code),
       CASE WHEN o.sku_id IS NOT NULL OR d.sku_id IS NOT NULL THEN 'public' WHEN s.status = 'archived' THEN 'retired' ELSE 'held' END
FROM dpg_catalog.legacy_link l JOIN dpg_catalog.sku s ON s.id = l.sku_id
LEFT JOIN dpg_catalog.public_option o ON o.sku_id = l.sku_id AND o.market = 'VN'
LEFT JOIN dpg_catalog.public_display_option d ON d.sku_id = l.sku_id
WHERE l.legacy_slug = ANY(slugs[1:200]) AND l.match IN ('exact', 'adapter_rule')
$function$;
