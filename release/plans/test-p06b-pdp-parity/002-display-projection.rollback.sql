-- Restores the pre-B2 bodies, then drops the display projection.
CREATE OR REPLACE FUNCTION dpg_catalog.read_public_option_extras(sku_ids bigint[])
RETURNS TABLE(sku_id bigint, kind text, key text, label text, value text, value_type text, unit text,
              display_order integer, url text, role text, rights text, width integer, height integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog'
AS $function$
WITH po AS MATERIALIZED (
  SELECT o.sku_id, o.product_id, o.price, o.can_buy FROM dpg_catalog.public_option o
  WHERE o.sku_id = ANY(sku_ids[1:100]) AND o.market = 'VN'
)
SELECT v.sku_id, 'voucher', 'voucher', v.stacking, v.amount_vnd::text, v.applies_to, 'VND', 0, NULL, NULL, NULL, NULL::int, NULL::int
FROM po JOIN dpg_catalog.voucher v ON v.sku_id = po.sku_id
WHERE po.can_buy AND po.price > 0 AND v.state = 'valid' AND v.price_status = 'PRICE_VERIFIED' AND v.amount_vnd > 0 AND v.amount_vnd < po.price
UNION ALL
SELECT po.sku_id, 'attribute', a.attribute_key, d.label_vi,
       coalesce(CASE WHEN d.value_type = 'enum' THEN (SELECT ev->>'label_vi' FROM jsonb_array_elements(d.enum_values) ev WHERE ev->>'value' = a.value_text LIMIT 1)
                     WHEN a.value_num IS NOT NULL THEN trim(to_char(a.value_num, 'FM999999990.###')) || coalesce(' ' || coalesce(a.value_unit, d.unit), '')
                     ELSE a.value_text END, a.value_json::text),
       d.value_type, d.unit, d.display_order, NULL, NULL, NULL, NULL, NULL
FROM po JOIN dpg_catalog.attribute_effective a ON (a.sku_id = po.sku_id OR (a.sku_id IS NULL AND a.product_id = po.product_id))
JOIN dpg_catalog.attribute_def d ON d.key = a.attribute_key
WHERE a.state = 'known'
UNION ALL
SELECT po.sku_id, 'media', m.kind, NULL, NULL, NULL, NULL, NULL, m.url, m.role, m.rights, m.width, m.height
FROM po JOIN dpg_catalog.media m ON (m.sku_id = po.sku_id OR (m.sku_id IS NULL AND m.product_id = po.product_id))
WHERE m.status = 'selected' AND m.role IN ('photo', 'option', 'technical') AND m.url ~ '^https://'
UNION ALL
SELECT po.sku_id, 'content', 'content', c.short_description, c.long_description, NULL, NULL, NULL, NULL, NULL, c.highlights::text, NULL, NULL
FROM po JOIN dpg_catalog.content c ON c.product_id = po.product_id
WHERE c.status = 'approved' AND c.locale = 'vi'
$function$;
CREATE OR REPLACE FUNCTION dpg_catalog.read_public_legacy_redirect(slugs text[])
RETURNS TABLE(legacy_slug text, mfr_code text, state text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog'
AS $function$
SELECT l.legacy_slug, o.mfr_code, CASE WHEN o.sku_id IS NOT NULL THEN 'public' WHEN s.status = 'archived' THEN 'retired' ELSE 'held' END
FROM dpg_catalog.legacy_link l JOIN dpg_catalog.sku s ON s.id = l.sku_id
LEFT JOIN dpg_catalog.public_option o ON o.sku_id = l.sku_id AND o.market = 'VN'
WHERE l.legacy_slug = ANY(slugs[1:200]) AND l.match IN ('exact', 'adapter_rule')
$function$;
DROP FUNCTION dpg_catalog.read_public_display(text, bigint[]);
DROP VIEW dpg_catalog.public_display_option;
