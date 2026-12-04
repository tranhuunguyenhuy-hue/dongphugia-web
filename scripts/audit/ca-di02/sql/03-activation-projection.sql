-- CA-DI02 #647 · 03 activation backlog projection (WP P0-A). READ-ONLY, TEST only. Simulation, no writes.
-- "ready" = every sku_readiness/sku_eligibility data gate passes EXCEPT sku.status (held/archived), lifecycle current, sanitary.
-- Legacy commercial class taken from the latest B01 price_version (website_status/outcome) already in TEST.
-- A_buy: PRICE_VERIFIED (new|confirmed) and a valid price → projected can_buy. B_quote: CONTACT_VERIFIED → projected quote-only.
-- Excluded: DISCONTINUED, archived SKUs, no price_version (needs review). Projection counts Products that would gain a public Card.
WITH ready AS (
  SELECT s.id sku_id, p.id product_id, p.brand, p.type48, s.status,
    EXISTS (SELECT 1 FROM dpg_catalog.public_card c WHERE c.product_id=p.id) card_public,
    EXISTS (SELECT 1 FROM dpg_catalog.price pr WHERE pr.sku_id=s.id AND pr.status='valid') priced,
    (SELECT pv.outcome||':'||coalesce(pv.website_status,'-') FROM dpg_catalog.price_version pv WHERE pv.sku_id=s.id ORDER BY pv.observed_at DESC, pv.id DESC LIMIT 1) last_pv
  FROM dpg_catalog.product p JOIN dpg_catalog.sku s ON s.product_id=p.id
  WHERE p.lifecycle='current' AND p.type48 IS NOT NULL AND p.type48<>'OUT_OF_SCOPE_KITCHEN' AND s.status<>'active'
    AND (p.kind IN ('item','set') OR (p.kind='part' AND p.type48 LIKE 'T10.%' AND EXISTS (SELECT 1 FROM dpg_catalog.legacy_link l WHERE l.sku_id=s.id AND l.match IN ('exact','adapter_rule'))))
    AND coalesce(p.display_name,p.official_title) IS NOT NULL AND p.source_document_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM dpg_catalog.attribute_value v WHERE v.state='conflict' AND (v.sku_id=s.id OR v.product_id=p.id))
    AND NOT EXISTS (SELECT 1 FROM dpg_catalog.code c JOIN dpg_catalog.code_conflict cc ON cc.brand=c.brand AND cc.market=c.market AND cc.code_key=c.code_key AND cc.state='open' WHERE c.sku_id=s.id)
    AND NOT (EXISTS (SELECT 1 FROM dpg_catalog.legacy_link l WHERE l.sku_id=s.id AND l.match='review') AND NOT EXISTS (SELECT 1 FROM dpg_catalog.legacy_link l WHERE l.sku_id=s.id AND l.match IN ('exact','adapter_rule')))
    AND EXISTS (SELECT 1 FROM dpg_catalog.media m WHERE (m.sku_id=s.id OR (m.product_id=p.id AND m.sku_id IS NULL)) AND (p.kind<>'part' OR m.sku_id=s.id)
      AND m.status IN ('selected','candidate') AND m.role IN ('photo','option') AND coalesce(m.kind,'photo') IN ('photo','detail','listing_derivative')
      AND ((coalesce(m.storage_ref LIKE 'bunny:dpg-media-staging:%' AND m.verified,false) AND m.status='selected') OR (NOT coalesce(m.storage_ref LIKE 'bunny:dpg-media-staging:%' AND m.verified,false) AND m.url LIKE 'https://dpg-products.b-cdn.net/%')))
), c AS (
  SELECT *, CASE WHEN status='archived' THEN 'X_archived'
    WHEN last_pv IN ('new:PRICE_VERIFIED','confirmed:PRICE_VERIFIED') AND priced THEN 'A_buy'
    WHEN last_pv LIKE '%:CONTACT_VERIFIED' THEN 'B_quote'
    WHEN last_pv LIKE '%:DISCONTINUED' THEN 'X_discontinued'
    ELSE 'R_review' END cls FROM ready
)
SELECT jsonb_build_object(
  'ready_not_active_skus', (SELECT count(*) FROM c),
  'skus_by_class_brand', (SELECT jsonb_object_agg(k,n) FROM (SELECT cls||'|'||brand k,count(*) n FROM c GROUP BY 1) q),
  'skus_by_class_cardstate', (SELECT jsonb_object_agg(k,n) FROM (SELECT cls||'|card_public='||card_public k,count(*) n FROM c GROUP BY 1) q),
  'new_cards_A_or_B_by_brand', (SELECT jsonb_object_agg(brand,n) FROM (SELECT brand,count(DISTINCT product_id) n FROM c WHERE cls IN ('A_buy','B_quote') AND NOT card_public GROUP BY 1) q),
  'new_cards_A_only_by_brand', (SELECT jsonb_object_agg(brand,n) FROM (SELECT brand,count(DISTINCT product_id) n FROM c WHERE cls='A_buy' AND NOT card_public GROUP BY 1) q),
  'extra_options_on_existing_cards_A_or_B', (SELECT count(*) FROM c WHERE cls IN ('A_buy','B_quote') AND card_public),
  'new_cards_A_or_B_by_type', (SELECT jsonb_object_agg(k,n) FROM (SELECT type48||'|'||brand k,count(DISTINCT product_id) n FROM c WHERE cls IN ('A_buy','B_quote') AND NOT card_public GROUP BY 1) q),
  'types_newly_public', (SELECT jsonb_agg(DISTINCT type48) FROM c WHERE cls IN ('A_buy','B_quote') AND NOT EXISTS (SELECT 1 FROM dpg_catalog.public_card pc WHERE pc.type48=c.type48)),
  'digest_md5', (SELECT md5(string_agg(sku_id||':'||cls, ',' ORDER BY sku_id)) FROM c)
) AS activation_projection;
