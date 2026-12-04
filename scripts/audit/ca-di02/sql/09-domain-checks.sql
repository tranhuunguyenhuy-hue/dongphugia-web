-- CA-DI02 #647 · 09 data-domain checks: finish sibling groups, duplicate titles, media/image state, content, price/voucher coherence,
-- source documents, exceptions. READ-ONLY, TEST only. Whole-population counts (no sampling).
WITH s AS (
  SELECT p.id product_id, p.brand, coalesce(p.type48,'(untyped)') t, s.id sku_id, s.mfr_code, s.status,
    CASE WHEN p.brand='TOTO' THEN regexp_replace(upper(s.mfr_code),'#[A-Z0-9]+$','') ELSE regexp_replace(upper(s.mfr_code),'/(BW1|SG9|BKG|[A-Z]{2}[0-9])$','') END base,
    CASE WHEN p.brand='TOTO' THEN substring(upper(s.mfr_code) from '#([A-Z0-9]+)$') ELSE substring(upper(s.mfr_code) from '/(BW1|SG9|BKG|[A-Z]{2}[0-9])$') END fin,
    EXISTS (SELECT 1 FROM dpg_catalog.public_card c WHERE c.product_id=p.id) card_pub
  FROM dpg_catalog.product p JOIN dpg_catalog.sku s ON s.product_id=p.id
  WHERE p.lifecycle='current' AND p.type48 IS DISTINCT FROM 'OUT_OF_SCOPE_KITCHEN' AND s.status<>'archived'
), g AS (SELECT brand, base, count(DISTINCT product_id) n_prod, count(DISTINCT fin) n_fin, count(DISTINCT product_id) FILTER (WHERE card_pub) n_pub FROM s GROUP BY 1,2 HAVING count(DISTINCT product_id)>1 AND count(DISTINCT fin)>=2),
gp AS (SELECT DISTINCT s.brand, s.base, s.product_id, s.t, s.card_pub FROM s JOIN g USING (brand, base)),
pub AS (SELECT p.id product_id, p.brand, p.type48 FROM dpg_catalog.public_card c JOIN dpg_catalog.product p ON p.id=c.product_id),
dup AS (SELECT p.brand, lower(normalize(p.official_title,NFC)) tt, count(*) n, count(*) FILTER (WHERE EXISTS (SELECT 1 FROM dpg_catalog.public_card c WHERE c.product_id=p.id)) np FROM dpg_catalog.product p WHERE p.lifecycle='current' AND p.type48 IS DISTINCT FROM 'OUT_OF_SCOPE_KITCHEN' GROUP BY 1,2 HAVING count(*)>1),
pm AS (SELECT o.sku_id, o.product_id, o.image_state, o.price, o.list_price, o.sale_price, o.priced, o.can_buy, o.can_quote FROM dpg_catalog.public_option o)
SELECT jsonb_build_object(
 'finish_sibling_groups', (SELECT jsonb_build_object('groups',count(*),'products',sum(n_prod),'public_cards',sum(n_pub),'cards_if_grouped',count(*) FILTER (WHERE n_pub>0)) FROM g),
 'finish_sibling_groups_by_brand', (SELECT jsonb_object_agg(brand, jsonb_build_array(gr, pr, pc, cg)) FROM (SELECT brand, count(*) gr, sum(n_prod) pr, sum(n_pub) pc, count(*) FILTER (WHERE n_pub>0) cg FROM g GROUP BY 1) q),
 'finish_sibling_products_by_type_pub', (SELECT jsonb_object_agg(k,n) FROM (SELECT brand||'|'||t||'|pub='||card_pub k, count(*) n FROM gp GROUP BY 1) q),
 'duplicate_titles_by_brand', (SELECT jsonb_object_agg(brand, jsonb_build_array(g, n, gp, npub)) FROM (SELECT brand, count(*) g, sum(n) n, count(*) FILTER (WHERE np>1) gp, sum(np) npub FROM dup GROUP BY 1) q),
 'title_flags', (SELECT jsonb_object_agg(k,n) FROM (SELECT CASE WHEN official_title ~* 'bỏ mẫu' THEN 'bo_mau' WHEN official_title ~* 'ngừng|ngưng sản xuất' THEN 'ngung_sx' WHEN official_title ~* 'thanh lý' THEN 'thanh_ly' ELSE 'other' END k, count(*) n FROM dpg_catalog.product WHERE lifecycle='current' GROUP BY 1) q),
 'public_option_image_state', (SELECT jsonb_object_agg(coalesce(image_state,'∅'),n) FROM (SELECT image_state, count(*) n FROM pm GROUP BY 1) q),
 'public_card_image_state', (SELECT jsonb_object_agg(coalesce(image_state,'∅'),n) FROM (SELECT image_state, count(*) n FROM dpg_catalog.public_card GROUP BY 1) q),
 'media_public_products', (SELECT jsonb_build_object('cards',count(*),'with_hero_grade',count(*) FILTER (WHERE EXISTS (SELECT 1 FROM dpg_catalog.media m WHERE m.product_id=pub.product_id AND m.hero_grade IS NOT NULL)),'with_bunny_verified',count(*) FILTER (WHERE EXISTS (SELECT 1 FROM dpg_catalog.media m WHERE m.product_id=pub.product_id AND m.storage_ref LIKE 'bunny:%' AND m.verified)),'photos_ge3',count(*) FILTER (WHERE (SELECT count(*) FROM dpg_catalog.media m WHERE m.product_id=pub.product_id AND m.status IN ('selected','candidate') AND m.role IN ('photo','option'))>=3)) FROM pub),
 'media_status_role_kind', (SELECT jsonb_object_agg(k,n) FROM (SELECT coalesce(status,'∅')||'|'||coalesce(role,'∅')||'|'||coalesce(kind,'∅') k, count(*) n FROM dpg_catalog.media GROUP BY 1) q),
 'media_storage', (SELECT jsonb_object_agg(k,n) FROM (SELECT CASE WHEN storage_ref LIKE 'bunny:dpg-media-staging:%' THEN 'bunny_staging' WHEN storage_ref IS NULL THEN 'none' ELSE split_part(storage_ref,':',1) END||'|verified='||coalesce(verified::text,'∅')||'|'||CASE WHEN url LIKE 'https://dpg-products.b-cdn.net/%' THEN 'legacy_cdn' ELSE 'other_url' END k, count(*) n FROM dpg_catalog.media GROUP BY 1) q),
 'content_public', (SELECT jsonb_object_agg(k,n) FROM (SELECT coalesce((SELECT string_agg(DISTINCT c.status, '+') FROM dpg_catalog.content c WHERE c.product_id=pub.product_id),'none') k, count(*) n FROM pub GROUP BY 1) q),
 'content_fields_approved', (SELECT jsonb_build_object('n',count(*),'short',count(*) FILTER (WHERE short_description IS NOT NULL),'long',count(*) FILTER (WHERE long_description IS NOT NULL),'highlights',count(*) FILTER (WHERE highlights IS NOT NULL AND highlights<>'[]'::jsonb),'seo_title',count(*) FILTER (WHERE seo_title IS NOT NULL),'install_guide',count(*) FILTER (WHERE install_guide IS NOT NULL)) FROM dpg_catalog.content WHERE status='approved'),
 'price_coherence_public', (SELECT jsonb_build_object('options',count(*),'priced',count(*) FILTER (WHERE priced),'sale_gt_list',count(*) FILTER (WHERE sale_price>list_price),'price_le_0',count(*) FILTER (WHERE price<=0),'price_lt_100k',count(*) FILTER (WHERE price<100000),'buy_without_price',count(*) FILTER (WHERE can_buy AND NOT priced),'quote_only',count(*) FILTER (WHERE can_quote AND NOT can_buy)) FROM pm),
 'voucher_coherence', (SELECT jsonb_build_object('rows',count(*),'by_state',(SELECT jsonb_object_agg(state,n) FROM (SELECT state,count(*) n FROM dpg_catalog.voucher GROUP BY 1) q),'on_public_option',count(*) FILTER (WHERE EXISTS (SELECT 1 FROM pm WHERE pm.sku_id=v.sku_id)),'ge_price',count(*) FILTER (WHERE EXISTS (SELECT 1 FROM dpg_catalog.price pr WHERE pr.sku_id=v.sku_id AND pr.status='valid' AND v.amount_vnd>=pr.price))) FROM dpg_catalog.voucher v WHERE v.state='valid'),
 'source_documents', (SELECT jsonb_object_agg(k,n) FROM (SELECT coalesce(authority,'∅')||'|'||coalesce(kind,'∅') k, count(*) n FROM dpg_catalog.source_document GROUP BY 1) q),
 'exceptions', (SELECT jsonb_object_agg(k,n) FROM (SELECT kind||'|'||state k, count(*) n FROM dpg_catalog.exception GROUP BY 1) q),
 'digest_md5', (SELECT md5(string_agg(brand||base||n_prod, ',' ORDER BY brand, base)) FROM g)
) AS domain_checks;
