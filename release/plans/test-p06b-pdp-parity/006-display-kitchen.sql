-- #670 (Owner/PM GO 7491767349): TOTO/INAX kitchen products that still have a live legacy PDP keep an information-only PDP instead of a 410.
-- This is the explicit conflict with the V1 retirement policy (thiet-bi-bep): the affected rows are the CA SKUs of kind kitchen_out_of_scope with a
-- verified exact/adapter legacy link. Same view, same columns, same display rules (price NULL, no buy/quote/index claim); only the kind list widens.
CREATE OR REPLACE VIEW dpg_catalog.public_display_option WITH (security_barrier = true) AS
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
  AND r.name_ok AND (r.kind IN ('item', 'set', 'kitchen_out_of_scope') OR (r.kind = 'part' AND r.type48 LIKE 'T10.%'))
  AND p.source_document_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM dpg_catalog.attribute_value v WHERE v.state = 'conflict' AND (v.sku_id = r.sku_id OR v.product_id = r.product_id))
  AND EXISTS (SELECT 1 FROM dpg_catalog.legacy_link l WHERE l.sku_id = r.sku_id AND l.match IN ('exact', 'adapter_rule'))
  AND NOT EXISTS (SELECT 1 FROM dpg_catalog.code_conflict cc WHERE cc.brand = r.brand AND cc.market = r.market AND cc.state = 'open'
                  AND cc.code_key = upper(regexp_replace(r.mfr_code, '[[:space:]]', '', 'g')));
