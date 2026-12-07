-- #670 B2 (Owner/PM GO 7491767349): information-only PDP projection for TOTO/INAX legacy products that are not publicly listable
-- (held, archived, unclassified, lifecycle not current, missing verified media). TEST only. Display is separate from list/buy/quote/index:
-- every row here has price NULL, can_buy = can_quote = can_index = false. Identity evidence required: source document, a product name,
-- an item/set/T10-part kind, a verified exact/adapter legacy link (the legacy PDP this row keeps), no attribute conflict, no open code conflict.
-- Status, lifecycle, taxonomy type and media are NOT required (legacy active/inactive is never an exclusion). Nothing is activated.
CREATE VIEW dpg_catalog.public_display_option WITH (security_barrier = true) AS
SELECT r.sku_id, r.product_id, r.brand, r.market, r.mfr_code, r.option_label, r.is_option, r.product_key,
       coalesce(r.type48, '') AS type48,
       coalesce(p.display_name, p.official_title) AS name, p.official_title,
       NULL::numeric AS price, NULL::numeric AS list_price, NULL::numeric AS sale_price, NULL::text AS price_basis,
       false AS priced, false AS can_buy, false AS can_quote, false AS can_index, false AS via_exception,
       img.url AS image_url, coalesce(img.state, 'missing') AS image_state,
       upper(regexp_replace(r.mfr_code, '[[:space:]]', '', 'g')) AS code_key
FROM dpg_catalog.sku_readiness r
JOIN dpg_catalog.product p ON p.id = r.product_id
LEFT JOIN LATERAL (
  SELECT d.url, d.state FROM (
    SELECT m.id, m.status, m.kind, m.hero_grade, m.sku_id, m.source,
      CASE WHEN m.storage_ref ~~ 'bunny:dpg-media-staging:%' AND m.verified THEN 'https://dpg-media-staging.b-cdn.net/' || substr(m.storage_ref, length('bunny:dpg-media-staging:') + 1)
           WHEN m.url ~~ 'https://dpg-products.b-cdn.net/%' THEN m.url END AS url,
      CASE WHEN m.storage_ref ~~ 'bunny:dpg-media-staging:%' AND m.verified THEN 'delivered' WHEN m.url ~~ 'https://dpg-products.b-cdn.net/%' THEN 'live_cdn' END AS state
    FROM dpg_catalog.media m
    WHERE m.status IN ('selected', 'candidate') AND m.role IN ('photo', 'option') AND coalesce(m.kind, 'photo') IN ('photo', 'detail', 'listing_derivative')
      AND (m.sku_id = r.sku_id OR (m.product_id = r.product_id AND m.sku_id IS NULL))
  ) d WHERE d.url IS NOT NULL AND (d.status = 'selected' OR d.state = 'live_cdn')
  ORDER BY (d.status = 'selected') DESC, (d.sku_id IS NOT NULL) DESC, d.id LIMIT 1
) img ON true
WHERE r.market = 'VN' AND r.brand IN ('TOTO', 'INAX')
  AND NOT EXISTS (SELECT 1 FROM dpg_catalog.sku_eligibility e WHERE e.sku_id = r.sku_id AND e.can_list)
  AND r.name_ok AND (r.kind IN ('item', 'set') OR (r.kind = 'part' AND r.type48 LIKE 'T10.%'))
  AND p.source_document_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM dpg_catalog.attribute_value v WHERE v.state = 'conflict' AND (v.sku_id = r.sku_id OR v.product_id = r.product_id))
  AND EXISTS (SELECT 1 FROM dpg_catalog.legacy_link l WHERE l.sku_id = r.sku_id AND l.match IN ('exact', 'adapter_rule'))
  AND NOT EXISTS (SELECT 1 FROM dpg_catalog.code_conflict cc WHERE cc.brand = r.brand AND cc.market = r.market AND cc.state = 'open'
                  AND cc.code_key = upper(regexp_replace(r.mfr_code, '[[:space:]]', '', 'g')));
REVOKE ALL ON dpg_catalog.public_display_option FROM PUBLIC;

CREATE FUNCTION dpg_catalog.read_public_display(p_code text, p_skus bigint[] DEFAULT NULL)
RETURNS TABLE(sku_id bigint, product_id bigint, brand text, market text, mfr_code text, option_label text, type48 text, name text,
              image_url text, image_state text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog'
AS $function$
SELECT d.sku_id, d.product_id, d.brand, d.market, d.mfr_code, d.option_label, d.type48, d.name, d.image_url, d.image_state
FROM dpg_catalog.public_display_option d
WHERE (p_code IS NOT NULL AND d.code_key = p_code) OR d.sku_id = ANY(coalesce(p_skus[1:100], '{}'::bigint[]))
ORDER BY d.mfr_code, d.sku_id LIMIT 100
$function$;
REVOKE ALL ON FUNCTION dpg_catalog.read_public_display(text, bigint[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION dpg_catalog.read_public_display(text, bigint[]) TO dpg_catalog_ro;

-- Extras (attributes, media, content) also serve display SKUs; vouchers stay buy-only (display rows carry no price).
CREATE OR REPLACE FUNCTION dpg_catalog.read_public_option_extras(sku_ids bigint[])
RETURNS TABLE(sku_id bigint, kind text, key text, label text, value text, value_type text, unit text,
              display_order integer, url text, role text, rights text, width integer, height integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog'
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
SELECT po.sku_id, 'media', m.kind, NULL, NULL, NULL, NULL, NULL, m.url, m.role, m.rights, m.width, m.height
FROM po JOIN dpg_catalog.media m ON (m.sku_id = po.sku_id OR (m.sku_id IS NULL AND m.product_id = po.product_id))
WHERE m.status = 'selected' AND m.role IN ('photo', 'option', 'technical') AND m.url ~ '^https://'
UNION ALL
SELECT po.sku_id, 'content', 'content', c.short_description, c.long_description, NULL, NULL, NULL, NULL, NULL, c.highlights::text, NULL, NULL
FROM po JOIN dpg_catalog.content c ON c.product_id = po.product_id
WHERE c.status = 'approved' AND c.locale = 'vi'
$function$;

-- Legacy redirect: a legacy slug whose SKU has a PDP (listable OR display) is `public` (exact-equivalent 301 to /san-pham/<code>);
-- archived without a PDP stays `retired`; everything else `held`.
CREATE OR REPLACE FUNCTION dpg_catalog.read_public_legacy_redirect(slugs text[])
RETURNS TABLE(legacy_slug text, mfr_code text, state text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog'
AS $function$
SELECT l.legacy_slug, coalesce(o.mfr_code, d.mfr_code),
       CASE WHEN o.sku_id IS NOT NULL OR d.sku_id IS NOT NULL THEN 'public' WHEN s.status = 'archived' THEN 'retired' ELSE 'held' END
FROM dpg_catalog.legacy_link l JOIN dpg_catalog.sku s ON s.id = l.sku_id
LEFT JOIN dpg_catalog.public_option o ON o.sku_id = l.sku_id AND o.market = 'VN'
LEFT JOIN dpg_catalog.public_display_option d ON d.sku_id = l.sku_id
WHERE l.legacy_slug = ANY(slugs[1:200]) AND l.match IN ('exact', 'adapter_rule')
$function$;
