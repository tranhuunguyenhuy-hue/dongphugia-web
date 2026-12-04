-- CA-DI02 #647 · 08b public multi-option Cards, held finishes on public Cards, cross-Product finish siblings and representative cases. READ-ONLY, TEST only.
-- base = mfr_code without official finish suffix (TOTO #XXX; INAX /BW1|/SG9|/BKG|/XX9). Manufacturer codes are public catalogue identifiers.
WITH s AS (
  SELECT p.id product_id, p.product_key, p.brand, p.type48, p.kind, s.id sku_id, s.mfr_code, s.option_label, s.status,
    CASE WHEN p.brand='TOTO' THEN regexp_replace(upper(s.mfr_code),'#[A-Z0-9]+$','') ELSE regexp_replace(upper(s.mfr_code),'/(BW1|SG9|BKG|[A-Z]{2}[0-9])$','') END base,
    CASE WHEN p.brand='TOTO' THEN substring(upper(s.mfr_code) from '#([A-Z0-9]+)$') ELSE substring(upper(s.mfr_code) from '/(BW1|SG9|BKG|[A-Z]{2}[0-9])$') END fin,
    o.sku_id IS NOT NULL pub, o.priced, o.can_buy, (c.product_id IS NOT NULL) card_pub
  FROM dpg_catalog.product p JOIN dpg_catalog.sku s ON s.product_id=p.id LEFT JOIN dpg_catalog.public_option o ON o.sku_id=s.id LEFT JOIN dpg_catalog.public_card c ON c.product_id=p.id
  WHERE p.lifecycle='current' AND p.type48 IS DISTINCT FROM 'OUT_OF_SCOPE_KITCHEN' AND s.status<>'archived'
), card AS (
  SELECT product_id, count(*) FILTER (WHERE pub) n_pub, count(*) FILTER (WHERE pub AND option_label IS NOT NULL) n_pub_lab, count(DISTINCT option_label) FILTER (WHERE pub) n_pub_lab_d,
    count(*) FILTER (WHERE pub AND priced) n_pub_priced, count(*) FILTER (WHERE status='held') n_held, count(*) FILTER (WHERE status='held' AND option_label IS NOT NULL) n_held_lab
  FROM s WHERE card_pub GROUP BY 1
), sib AS (
  SELECT brand, base, count(DISTINCT product_id) n_prod, count(DISTINCT product_id) FILTER (WHERE card_pub) n_pub_cards, count(DISTINCT fin) n_fin
  FROM s WHERE fin IS NOT NULL OR base<>upper(mfr_code) OR true GROUP BY 1,2
)
SELECT jsonb_build_object(
 'public_cards_with_gt1_option', (SELECT jsonb_build_object('cards',count(*),'options',sum(n_pub),'all_labelled',count(*) FILTER (WHERE n_pub_lab=n_pub),'labels_distinct',count(*) FILTER (WHERE n_pub_lab_d=n_pub),'all_priced',count(*) FILTER (WHERE n_pub_priced=n_pub)) FROM card WHERE n_pub>1),
 'public_cards_with_held_options', (SELECT jsonb_build_object('cards',count(*),'held_skus',sum(n_held),'held_labelled',sum(n_held_lab),'cards_single_pub_option',count(*) FILTER (WHERE n_pub=1)) FROM card WHERE n_held>0),
 'cross_product_siblings', (SELECT jsonb_object_agg(k,n) FROM (SELECT brand||'|products_per_base='||CASE WHEN n_prod=1 THEN '1' WHEN n_prod=2 THEN '2' ELSE '3+' END||'|finishes='||CASE WHEN n_fin<=1 THEN '0-1' ELSE '2+' END k, count(*) n FROM sib GROUP BY 1) q),
 'sibling_bases_multi_public_cards', (SELECT jsonb_object_agg(brand,n) FROM (SELECT brand, count(*) n FROM sib WHERE n_pub_cards>1 GROUP BY 1) q),
 'finish_codes_on_separate_products', (SELECT jsonb_object_agg(k,n) FROM (SELECT s.brand||'|'||s.fin k, count(DISTINCT s.product_id) n FROM s JOIN sib USING (brand, base) WHERE sib.n_prod>1 AND s.fin IS NOT NULL GROUP BY 1) q),
 'examples', jsonb_build_object(
   'toto_multi_option_card', (SELECT jsonb_agg(jsonb_build_array(product_key, type48, mfr_code, option_label, status, pub, can_buy)) FROM (SELECT * FROM s WHERE product_id=(SELECT product_id FROM card WHERE n_pub>2 ORDER BY n_pub DESC, product_id LIMIT 1) ORDER BY mfr_code) x),
   'toto_card_with_held_finishes', (SELECT jsonb_agg(jsonb_build_array(product_key, type48, mfr_code, option_label, status, pub, can_buy)) FROM (SELECT * FROM s WHERE product_id=(SELECT product_id FROM card WHERE n_pub=1 AND n_held>=3 ORDER BY n_held DESC, product_id LIMIT 1) ORDER BY mfr_code) x),
   'inax_sibling_products', (SELECT jsonb_agg(jsonb_build_array(product_key, type48, mfr_code, option_label, status, card_pub)) FROM (SELECT * FROM s WHERE brand='INAX' AND base=(SELECT base FROM sib WHERE brand='INAX' AND n_prod>1 AND n_fin>1 ORDER BY n_pub_cards DESC, base LIMIT 1) ORDER BY mfr_code) x),
   'toto_sibling_products', (SELECT jsonb_agg(jsonb_build_array(product_key, type48, mfr_code, option_label, status, card_pub)) FROM (SELECT * FROM s WHERE brand='TOTO' AND base=(SELECT base FROM sib WHERE brand='TOTO' AND n_prod>1 AND n_fin>1 ORDER BY n_pub_cards DESC, base LIMIT 1) ORDER BY mfr_code) x),
   'set_product', (SELECT jsonb_agg(jsonb_build_array(product_key, type48, mfr_code, option_label, status, card_pub)) FROM (SELECT * FROM s WHERE product_id=(SELECT product_id FROM s WHERE kind='set' ORDER BY card_pub DESC, product_id LIMIT 1)) x)),
 'kind_set_count', (SELECT jsonb_object_agg(k,n) FROM (SELECT brand||'|'||coalesce(type48,'-')||'|pub='||card_pub k, count(DISTINCT product_id) n FROM s WHERE kind='set' GROUP BY 1) q),
 'digest_md5', (SELECT md5(string_agg(brand||base||n_prod||n_fin, ',' ORDER BY brand, base)) FROM sib)
) AS finish_config2;
