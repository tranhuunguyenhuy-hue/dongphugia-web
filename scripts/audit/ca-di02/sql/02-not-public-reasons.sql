-- CA-DI02 #647 · 02 not-public reason decomposition. READ-ONLY, TEST only. Aggregates only.
-- Population: current sanitary Products (lifecycle='current', type48 IS DISTINCT FROM kitchen) without a public_card row.
-- SKU gate flags mirror dpg_catalog.sku_readiness / sku_eligibility exactly; a Product-level gate FAILS when it fails on every SKU.
-- Primary reason = first failing Product-level gate in this precedence (mutually exclusive):
--   1 no_sku · 2 identity_conflict (open code conflict / attribute conflict / review-only link) · 3 untyped · 4 part_outside_t10
--   5 no_name · 6 no_source_document · 7 no_deliverable_media · 8 activation_pending (every data gate passes on >=1 SKU but status<>'active')
--   9 mixed (each SKU fails a different gate).
WITH s AS (
  SELECT s.id sku_id, p.id product_id, p.brand, coalesce(split_part(p.type48,'.',1),'(untyped)') grp, p.type48, p.kind,
    s.status,
    (p.type48 IS NULL) f_untyped,
    (p.kind <> ALL (ARRAY['item','set']) AND NOT (p.kind='part' AND p.type48 LIKE 'T10.%')) f_part,
    (coalesce(p.display_name,p.official_title) IS NULL) f_name,
    (p.source_document_id IS NULL) f_source,
    (EXISTS (SELECT 1 FROM dpg_catalog.attribute_value v WHERE v.state='conflict' AND (v.sku_id=s.id OR v.product_id=p.id))) f_attr_conflict,
    (EXISTS (SELECT 1 FROM dpg_catalog.legacy_link l WHERE l.sku_id=s.id AND l.match='review') AND NOT EXISTS (SELECT 1 FROM dpg_catalog.legacy_link l WHERE l.sku_id=s.id AND l.match IN ('exact','adapter_rule'))) f_review,
    (EXISTS (SELECT 1 FROM dpg_catalog.code c JOIN dpg_catalog.code_conflict cc ON cc.brand=c.brand AND cc.market=c.market AND cc.code_key=c.code_key AND cc.state='open' WHERE c.sku_id=s.id)
      OR EXISTS (SELECT 1 FROM dpg_catalog.code_conflict cc WHERE cc.brand=s.brand AND cc.market=s.market AND cc.state='open' AND cc.code_key=upper(regexp_replace(s.mfr_code,'[[:space:]]','','g')))) f_code_conflict,
    NOT EXISTS (SELECT 1 FROM dpg_catalog.media m WHERE (m.sku_id=s.id OR (m.product_id=p.id AND m.sku_id IS NULL)) AND (p.kind<>'part' OR m.sku_id=s.id)
      AND m.status IN ('selected','candidate') AND m.role IN ('photo','option') AND coalesce(m.kind,'photo') IN ('photo','detail','listing_derivative')
      AND ((coalesce(m.storage_ref LIKE 'bunny:dpg-media-staging:%' AND m.verified,false) AND m.status='selected') OR (NOT coalesce(m.storage_ref LIKE 'bunny:dpg-media-staging:%' AND m.verified,false) AND m.url LIKE 'https://dpg-products.b-cdn.net/%'))) f_media,
    (p.kind='part' AND p.type48 LIKE 'T10.%' AND NOT EXISTS (SELECT 1 FROM dpg_catalog.legacy_link l WHERE l.sku_id=s.id AND l.match IN ('exact','adapter_rule'))) f_t10_nolink,
    (s.status<>'active') f_status,
    EXISTS (SELECT 1 FROM dpg_catalog.price pr WHERE pr.sku_id=s.id AND pr.status='valid') priced,
    EXISTS (SELECT 1 FROM dpg_catalog.legacy_link l WHERE l.sku_id=s.id) linked
  FROM dpg_catalog.product p JOIN dpg_catalog.sku s ON s.product_id=p.id
  WHERE p.lifecycle='current' AND p.type48 IS DISTINCT FROM 'OUT_OF_SCOPE_KITCHEN'
    AND NOT EXISTS (SELECT 1 FROM dpg_catalog.public_card c WHERE c.product_id=p.id)
), pr AS (
  SELECT product_id, brand, grp,
    bool_and(f_attr_conflict OR f_review OR f_code_conflict OR f_t10_nolink) g_identity, bool_and(f_untyped) g_untyped, bool_and(f_part) g_part,
    bool_and(f_name) g_name, bool_and(f_source) g_source, bool_and(f_media) g_media,
    bool_or(NOT (f_attr_conflict OR f_review OR f_code_conflict OR f_t10_nolink OR f_untyped OR f_part OR f_name OR f_source OR f_media)) data_ok_any,
    bool_or(f_status) any_status, bool_or(priced) priced, bool_or(linked) linked, count(*) skus,
    bool_or(f_attr_conflict) x_attr_conflict, bool_or(f_review) x_review, bool_or(f_code_conflict) x_code_conflict,
    bool_or(f_untyped) x_untyped, bool_or(f_part) x_part, bool_or(f_name) x_name, bool_or(f_source) x_source, bool_or(f_media) x_media, bool_or(f_status) x_status
  FROM s GROUP BY 1,2,3
), np AS (
  SELECT p.id product_id, p.brand, coalesce(split_part(p.type48,'.',1),'(untyped)') grp FROM dpg_catalog.product p
  WHERE p.lifecycle='current' AND p.type48 IS DISTINCT FROM 'OUT_OF_SCOPE_KITCHEN' AND NOT EXISTS (SELECT 1 FROM dpg_catalog.sku s WHERE s.product_id=p.id)
), r AS (
  SELECT product_id, brand, grp, CASE
    WHEN g_identity THEN '2_identity_conflict' WHEN g_untyped THEN '3_untyped' WHEN g_part THEN '4_part_outside_t10'
    WHEN g_name THEN '5_no_name' WHEN g_source THEN '6_no_source_document' WHEN g_media THEN '7_no_deliverable_media'
    WHEN data_ok_any THEN '8_activation_pending' ELSE '9_mixed' END reason, priced, linked,
    x_attr_conflict, x_review, x_code_conflict, x_untyped, x_part, x_name, x_source, x_media, x_status
  FROM pr
  UNION ALL SELECT product_id, brand, grp, '1_no_sku', false, false, false,false,false,false,false,false,false,false,false FROM np
)
SELECT jsonb_build_object(
  'population', (SELECT count(*) FROM r),
  'primary_by_reason_brand', (SELECT jsonb_object_agg(k,n) FROM (SELECT reason||'|'||brand k, count(*) n FROM r GROUP BY 1) q),
  'primary_by_reason_priced', (SELECT jsonb_object_agg(k,n) FROM (SELECT reason||'|priced='||priced k, count(*) n FROM r GROUP BY 1) q),
  'primary_by_reason_group', (SELECT jsonb_object_agg(k,n) FROM (SELECT reason||'|'||grp k, count(*) n FROM r GROUP BY 1) q),
  'secondary_flags_any_sku', jsonb_build_object('attr_conflict',(SELECT count(*) FROM r WHERE x_attr_conflict),'review_link_only',(SELECT count(*) FROM r WHERE x_review),'open_code_conflict',(SELECT count(*) FROM r WHERE x_code_conflict),
     'untyped',(SELECT count(*) FROM r WHERE x_untyped),'part_outside_t10',(SELECT count(*) FROM r WHERE x_part),'no_name',(SELECT count(*) FROM r WHERE x_name),'no_source_document',(SELECT count(*) FROM r WHERE x_source),'no_deliverable_media',(SELECT count(*) FROM r WHERE x_media),'sku_not_active',(SELECT count(*) FROM r WHERE x_status)),
  'digest_md5', (SELECT md5(string_agg(product_id||':'||reason, ',' ORDER BY product_id)) FROM r)
) AS not_public;
