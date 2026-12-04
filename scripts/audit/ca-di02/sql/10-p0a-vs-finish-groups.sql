-- CA-DI02 #647 · 10 overlap of the P0-A activation projection (03) with cross-Product finish sibling groups (08b/09). READ-ONLY, TEST only.
-- Compares public Card counts after P0-A with and without grouping official finish siblings (same base code, ≥2 official finish suffixes).
WITH s AS (
  SELECT p.id product_id, p.brand, p.type48, p.kind, p.source_document_id, s.id sku_id, s.status, s.mfr_code,
    CASE WHEN p.brand='TOTO' THEN regexp_replace(upper(s.mfr_code),'#[A-Z0-9]+$','') ELSE regexp_replace(upper(s.mfr_code),'/(BW1|SG9|BKG|[A-Z]{2}[0-9])$','') END base,
    CASE WHEN p.brand='TOTO' THEN substring(upper(s.mfr_code) from '#([A-Z0-9]+)$') ELSE substring(upper(s.mfr_code) from '/(BW1|SG9|BKG|[A-Z]{2}[0-9])$') END fin,
    EXISTS (SELECT 1 FROM dpg_catalog.public_card c WHERE c.product_id=p.id) card_pub
  FROM dpg_catalog.product p JOIN dpg_catalog.sku s ON s.product_id=p.id
  WHERE p.lifecycle='current' AND p.type48 IS DISTINCT FROM 'OUT_OF_SCOPE_KITCHEN' AND s.status<>'archived'
), g AS (SELECT brand, base FROM s GROUP BY 1,2 HAVING count(DISTINCT product_id)>1 AND count(DISTINCT fin)>=2),
ready AS (
  SELECT s.*, (SELECT pv.outcome||':'||coalesce(pv.website_status,'-') FROM dpg_catalog.price_version pv WHERE pv.sku_id=s.sku_id ORDER BY pv.observed_at DESC, pv.id DESC LIMIT 1) last_pv,
    EXISTS (SELECT 1 FROM dpg_catalog.price pr WHERE pr.sku_id=s.sku_id AND pr.status='valid') priced
  FROM s WHERE s.type48 IS NOT NULL AND s.status='held' AND NOT s.card_pub
    AND (s.kind IN ('item','set') OR (s.kind='part' AND s.type48 LIKE 'T10.%' AND EXISTS (SELECT 1 FROM dpg_catalog.legacy_link l WHERE l.sku_id=s.sku_id AND l.match IN ('exact','adapter_rule'))))
    AND s.source_document_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM dpg_catalog.attribute_value v WHERE v.state='conflict' AND (v.sku_id=s.sku_id OR v.product_id=s.product_id))
    AND NOT EXISTS (SELECT 1 FROM dpg_catalog.code c JOIN dpg_catalog.code_conflict cc ON cc.brand=c.brand AND cc.market=c.market AND cc.code_key=c.code_key AND cc.state='open' WHERE c.sku_id=s.sku_id)
    AND NOT (EXISTS (SELECT 1 FROM dpg_catalog.legacy_link l WHERE l.sku_id=s.sku_id AND l.match='review') AND NOT EXISTS (SELECT 1 FROM dpg_catalog.legacy_link l WHERE l.sku_id=s.sku_id AND l.match IN ('exact','adapter_rule')))
    AND EXISTS (SELECT 1 FROM dpg_catalog.media m WHERE (m.sku_id=s.sku_id OR (m.product_id=s.product_id AND m.sku_id IS NULL)) AND (s.kind<>'part' OR m.sku_id=s.sku_id)
      AND m.status IN ('selected','candidate') AND m.role IN ('photo','option') AND coalesce(m.kind,'photo') IN ('photo','detail','listing_derivative')
      AND ((coalesce(m.storage_ref LIKE 'bunny:dpg-media-staging:%' AND m.verified,false) AND m.status='selected') OR (NOT coalesce(m.storage_ref LIKE 'bunny:dpg-media-staging:%' AND m.verified,false) AND m.url LIKE 'https://dpg-products.b-cdn.net/%')))
), ab AS (SELECT DISTINCT product_id, brand, base FROM ready WHERE (last_pv IN ('new:PRICE_VERIFIED','confirmed:PRICE_VERIFIED') AND priced) OR last_pv LIKE '%:CONTACT_VERIFIED'),
abg AS (SELECT ab.*, (g.base IS NOT NULL) in_group FROM ab LEFT JOIN g USING (brand, base)),
cardsets AS (
  SELECT DISTINCT brand, base, product_id FROM s WHERE card_pub
  UNION SELECT brand, base, product_id FROM ab
)
SELECT jsonb_build_object(
 'p0a_new_cards', (SELECT count(DISTINCT product_id) FROM ab),
 'p0a_new_cards_in_finish_groups', (SELECT count(DISTINCT product_id) FROM abg WHERE in_group),
 'cards_after_p0a_ungrouped', (SELECT count(DISTINCT product_id) FROM cardsets),
 'cards_after_p0a_grouped', (SELECT count(*) FROM (SELECT DISTINCT CASE WHEN g.base IS NOT NULL THEN cs.brand||'|'||cs.base ELSE 'p'||cs.product_id END k FROM cardsets cs LEFT JOIN g USING (brand, base)) q),
 'cards_now_grouped', (SELECT count(*) FROM (SELECT DISTINCT CASE WHEN g.base IS NOT NULL THEN s.brand||'|'||s.base ELSE 'p'||s.product_id END k FROM s LEFT JOIN g USING (brand, base) WHERE s.card_pub) q),
 'digest_md5', (SELECT md5(string_agg(product_id||':'||in_group::int, ',' ORDER BY product_id)) FROM abg)
) AS p0a_vs_finish_groups;
