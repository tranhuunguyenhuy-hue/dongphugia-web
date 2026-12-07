-- #670 PDP UAT recovery (Owner-approved 7497030491 / 7497463758, PM GO 7498700582). TEST only.
-- 1) Restores the legacy description fallback (legacy_content_public, approved content first) that the display-projection revision of this
--    function dropped; information-only display PDPs get the same fallback.
-- 2) Media rows carry their legacy gallery position (selection_reason legacy:<legacy id>:<position>) in display_order so the PDP keeps the legacy order.
-- Same signature, same grants (EXECUTE dpg_catalog_ro only).
CREATE OR REPLACE FUNCTION dpg_catalog.read_public_option_extras(sku_ids bigint[])
 RETURNS TABLE(sku_id bigint, kind text, key text, label text, value text, value_type text, unit text, display_order integer, url text, role text, rights text, width integer, height integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
WITH po AS MATERIALIZED (
  SELECT o.sku_id, o.product_id, o.price, o.can_buy FROM dpg_catalog.public_option o
  WHERE o.sku_id = ANY(sku_ids[1:100]) AND o.market = 'VN'
  UNION ALL
  SELECT d.sku_id, d.product_id, NULL::numeric, false FROM dpg_catalog.public_display_option d
  WHERE d.sku_id = ANY(sku_ids[1:100])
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
SELECT po.sku_id, 'media', m.kind, NULL, NULL, NULL, NULL,
       CASE WHEN m.selection_reason ~ '^legacy:[0-9]+:[0-9]{3}$' THEN split_part(m.selection_reason, ':', 3)::int END,
       m.url, m.role, m.rights, m.width, m.height
FROM po JOIN dpg_catalog.media m ON (m.sku_id = po.sku_id OR (m.sku_id IS NULL AND m.product_id = po.product_id))
WHERE m.status = 'selected' AND m.role IN ('photo', 'option', 'technical') AND m.url ~ '^https://'
UNION ALL
SELECT po.sku_id, 'content', 'content', c.short_description, c.long_description, 'approved', NULL, NULL, NULL, NULL, c.highlights::text, NULL, NULL
FROM po JOIN dpg_catalog.content c ON c.product_id = po.product_id
WHERE c.status = 'approved' AND c.locale = 'vi'
UNION ALL
-- Legacy fallback: only when the product has no approved content (value_type marks the source for the UI).
SELECT po.sku_id, 'content', 'content', NULL, l.body, 'legacy', NULL, NULL, NULL, NULL, NULL, NULL, NULL
FROM po JOIN dpg_catalog.legacy_content_public l ON l.product_id = po.product_id
WHERE NOT EXISTS (SELECT 1 FROM dpg_catalog.content c WHERE c.product_id = po.product_id AND c.status = 'approved' AND c.locale = 'vi')
$function$;
