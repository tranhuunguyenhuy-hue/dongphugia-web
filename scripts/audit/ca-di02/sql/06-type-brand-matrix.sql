-- CA-DI02 #647 · 06 48-type × brand coverage matrix with P0 projections. READ-ONLY, TEST only. Simulation, no writes.
-- Reuses the R2 rule table and legacy subtype crosswalk S of 05 (identical CTEs r, s, sl). Effective type et = current type48, else the
-- proposed type when R2 and S do not disagree (classes K1/K2/K3 of 05); kitchen excluded. Gates = every sku_eligibility data gate except
-- sku.status and type. P0-A = typed current Products gaining a Card if gate-ready held SKUs with class A_buy/B_quote (03) are activated.
-- P0-B = untyped Products gaining a Card from typing alone (an active gate-ready SKU); P0-AB = typing plus A/B activation.
-- S is stored as id ranges (a-b:type) and expanded with generate_series; s_map_check must report n=656, md5 4e4ad0ddcaaa457e7b9af10f9829f5d6
-- (= md5 of the 05 inline list joined by ','; 05 file list is identical).
WITH r AS (SELECT * FROM (VALUES
  (2,'^(thân (bồn|bàn) cầu|phần bệ ngồi)','T10.01'),(3,'^nắp két','T10.03'),(4,'^két','T10.02'),(5,'^(mặt nạ xả|nút nhấn|tay gạt)','T10.05'),
  (6,'^(van (gật gù|điều chỉnh|chuyển hướng|nhiệt|ổn nhiệt)|bộ chuyển hướng|bộ điều khiển sen|bảng điều khiển sen|củ sen)','T04.03'),(7,'^đế washlet','T10.16'),(8,'^(van xả|bộ xả(?! nhấn))','T10.04'),
  (9,'^(ống thải|bộ ống|xi ?phông|siphon|bộ thoát|cổ thoát|bộ xả nhấn)|chữ p','T10.07'),(10,'^(thoát sàn|ga thoát|phễu thoát)','T10.08'),
  (11,'^(hộp âm|phụ kiện âm tường|van âm tường|van sen vòi âm tường|van dừng kèm phụ kiện âm tường|thân van|bộ trộn âm tường|tủ âm tường)','T10.13'),(12,'^(thanh trượt|gác sen|cút nối|giá treo sen|đế sen)','T10.11'),
  (13,'^dây (cấp|dẫn)','T10.10'),(14,'^van (cấp|khóa|góc|chặn)','T10.09'),(15,'^(chân chậu|chân lavabo|giá đỡ|giá treo chậu)','T10.06'),(16,'^(bộ nguồn|adapter|dây điện)','T10.14b'),(17,'^(bộ điều khiển|cảm biến|bo mạch|remote|điều khiển|mạch điện)','T10.14a'),
  (18,'^(động cơ|cụm sấy|quạt)','T10.14c'),(47,'^(gioăng|đệm|ron|đầu nối)','T10.15'),(48,'^(ốp|miếng ốp|nắp chụp|vít|bản lề|ốc|bộ vít|kẹp|đế cố định|bản đế)','T10.16'),
  (60,'^(bồn cầu|bàn cầu)(?!.*(của|cho) )','T01'),(61,'^(nắp (bồn|bàn) cầu|nắp rửa|nắp đóng êm|nắp điện tử|washlet|eco ?washer)(?!.*(của|cho) )','T02'),
  (62,'^(chậu (lavabo|rửa mặt|đặt bàn|âm bàn|bán âm|treo tường|dương vành)|lavabo|thân chậu)','T03.01'),(63,'^(tủ lavabo|bộ tủ chậu|tủ chậu)','T03.02'),
  (64,'^(vòi (chậu|lavabo|cảm ứng|nóng lạnh|lạnh|gật gù|rửa mặt)|sen vòi đơn)(?!.*(của|cho) )','T04.01'),(65,'^(sen cây|bộ sen|cây sen)','T04.02'),
  (66,'^(vòi xả bồn|vòi bồn tắm|sen vòi bồn tắm)','T04.04'),(67,'^(vòi xịt|vòi rửa vệ sinh)','T04.06'),(68,'^(tay sen|bát sen|sen tay|đầu sen)(?!.*(của|cho) )','T04.07'),
  (69,'^(bồn tắm|thân bồn tắm)','T05'),(70,'^(bồn tiểu|tiểu nam|tiểu nữ|thân sứ bồn tiểu)','T06.01'),(71,'^(bidet|chậu rửa vệ sinh)','T06.02'),
  (72,'^tủ gương','T07.02'),(73,'^gương','T07.01'),(74,'^(giá treo khăn|thanh treo khăn|vòng treo khăn|thanh vắt khăn|giá khăn)','T08.01'),(75,'^móc (treo|áo)(?! sen)','T08.02'),
  (76,'^kệ','T08.03'),(77,'^(hộp đựng giấy|giá (treo|để) giấy|lô giấy|hộp giấy)','T08.04'),(78,'^(cốc|giá cốc|cọ vệ sinh|giá để cốc)','T08.05'),(79,'^(bình xà phòng|đĩa (để )?xà phòng|hộp xà phòng|bình đựng xà)','T08.06'),
  (80,'^(tay vịn|thanh vịn)','T08.07'),(81,'^ghế tắm','T08.08'),(82,'^bộ phụ kiện phòng tắm','T08.10'),(83,'^thùng rác','T08.12'),(84,'^máy sấy tay','T09')
  ) x(ord,rx,t48)),
-- Supply the frozen private id:type list via psql variable ca_di02_subtype_map.
-- Snapshot input: 656 entries, canonical MD5 4e4ad0ddcaaa457e7b9af10f9829f5d6.
s AS (SELECT split_part(e,':',1)::int legacy_id, split_part(e,':',2) s48
      FROM unnest(string_to_array(:'ca_di02_subtype_map', ',')) AS entries(e)),
sl AS (SELECT DISTINCT ON (p.id) p.id product_id, s.s48 FROM s JOIN dpg_catalog.legacy_link l ON l.legacy_product_id=s.legacy_id AND l.match IN ('exact','adapter_rule') JOIN dpg_catalog.sku k ON k.id=l.sku_id JOIN dpg_catalog.product p ON p.id=k.product_id ORDER BY p.id, s.s48),
cls AS (
  SELECT p.id product_id, CASE WHEN r2 IS NOT NULL AND s48 IS NOT NULL AND r2<>s48 THEN NULL ELSE coalesce(r2,s48) END proposed
  FROM dpg_catalog.product p LEFT JOIN sl ON sl.product_id=p.id
  CROSS JOIN LATERAL (SELECT (SELECT t48 FROM r WHERE normalize(p.official_title,NFC) ~* r.rx ORDER BY ord LIMIT 1) r2) x
  WHERE p.lifecycle='current' AND p.type48 IS NULL
), k AS (
  SELECT s.id sku_id, p.id product_id, p.brand, p.lifecycle, p.type48, cls.proposed, coalesce(p.type48, cls.proposed) et, s.status,
    ((p.kind IN ('item','set') OR (p.kind='part' AND coalesce(p.type48,cls.proposed) LIKE 'T10.%' AND EXISTS (SELECT 1 FROM dpg_catalog.legacy_link l WHERE l.sku_id=s.id AND l.match IN ('exact','adapter_rule'))))
     AND coalesce(p.display_name,p.official_title) IS NOT NULL AND p.source_document_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM dpg_catalog.attribute_value v WHERE v.state='conflict' AND (v.sku_id=s.id OR v.product_id=p.id))
     AND NOT EXISTS (SELECT 1 FROM dpg_catalog.code c JOIN dpg_catalog.code_conflict cc ON cc.brand=c.brand AND cc.market=c.market AND cc.code_key=c.code_key AND cc.state='open' WHERE c.sku_id=s.id)
     AND NOT EXISTS (SELECT 1 FROM dpg_catalog.code_conflict cc WHERE cc.brand=s.brand AND cc.market=s.market AND cc.state='open' AND cc.code_key=upper(regexp_replace(s.mfr_code,'[[:space:]]','','g')))
     AND NOT (EXISTS (SELECT 1 FROM dpg_catalog.legacy_link l WHERE l.sku_id=s.id AND l.match='review') AND NOT EXISTS (SELECT 1 FROM dpg_catalog.legacy_link l WHERE l.sku_id=s.id AND l.match IN ('exact','adapter_rule')))
     AND EXISTS (SELECT 1 FROM dpg_catalog.media m WHERE (m.sku_id=s.id OR (m.product_id=p.id AND m.sku_id IS NULL)) AND (p.kind<>'part' OR m.sku_id=s.id)
      AND m.status IN ('selected','candidate') AND m.role IN ('photo','option') AND coalesce(m.kind,'photo') IN ('photo','detail','listing_derivative')
      AND ((coalesce(m.storage_ref LIKE 'bunny:dpg-media-staging:%' AND m.verified,false) AND m.status='selected') OR (NOT coalesce(m.storage_ref LIKE 'bunny:dpg-media-staging:%' AND m.verified,false) AND m.url LIKE 'https://dpg-products.b-cdn.net/%')))) gates_ok,
    EXISTS (SELECT 1 FROM dpg_catalog.price pr WHERE pr.sku_id=s.id AND pr.status='valid') priced,
    (SELECT pv.outcome||':'||coalesce(pv.website_status,'-') FROM dpg_catalog.price_version pv WHERE pv.sku_id=s.id ORDER BY pv.observed_at DESC, pv.id DESC LIMIT 1) last_pv
  FROM dpg_catalog.product p JOIN dpg_catalog.sku s ON s.product_id=p.id LEFT JOIN cls ON cls.product_id=p.id
  WHERE p.type48 IS DISTINCT FROM 'OUT_OF_SCOPE_KITCHEN'
), ka AS (
  SELECT *, CASE WHEN status='active' THEN 'active' WHEN status='archived' THEN 'X_archived'
    WHEN last_pv IN ('new:PRICE_VERIFIED','confirmed:PRICE_VERIFIED') AND priced THEN 'A_buy'
    WHEN last_pv LIKE '%:CONTACT_VERIFIED' THEN 'B_quote' WHEN last_pv LIKE '%:DISCONTINUED' THEN 'X_discontinued' ELSE 'R_review' END cls FROM k
), kp AS (
  SELECT product_id,
    bool_or(lifecycle='current' AND type48 IS NOT NULL AND gates_ok AND cls IN ('A_buy','B_quote')) act_typed,
    bool_or(type48 IS NULL AND proposed IS NOT NULL AND gates_ok AND cls='active') typ_only,
    bool_or(type48 IS NULL AND proposed IS NOT NULL AND gates_ok AND cls IN ('active','A_buy','B_quote')) typ_act,
    bool_or(lifecycle='current' AND gates_ok AND cls='A_buy') any_abuy, bool_or(priced) priced
  FROM ka GROUP BY 1
), pp AS (
  SELECT p.id product_id, p.brand, p.lifecycle, p.type48, cls.proposed, coalesce(p.type48,cls.proposed,'(untyped)') et,
    EXISTS (SELECT 1 FROM dpg_catalog.public_card c WHERE c.product_id=p.id) pub,
    coalesce(kp.act_typed,false) act_typed, coalesce(kp.typ_only,false) typ_only, coalesce(kp.typ_act,false) typ_act, coalesce(kp.any_abuy,false) any_abuy,
    (kp.product_id IS NOT NULL) has_sku, coalesce(kp.priced,false) priced
  FROM dpg_catalog.product p LEFT JOIN cls ON cls.product_id=p.id LEFT JOIN kp ON kp.product_id=p.id WHERE p.type48 IS DISTINCT FROM 'OUT_OF_SCOPE_KITCHEN'
), rows AS (
  SELECT et t, brand,
    count(*) FILTER (WHERE type48 IS NOT NULL OR et='(untyped)') products_all_typed_now,
    count(*) FILTER (WHERE lifecycle='current' AND type48 IS NOT NULL) current_typed,
    count(*) FILTER (WHERE lifecycle='current' AND type48 IS NULL AND proposed IS NOT NULL) current_untyped_proposed_here,
    count(*) FILTER (WHERE lifecycle='current' AND type48 IS NULL AND proposed IS NULL) current_untyped_unresolved,
    count(*) FILTER (WHERE lifecycle='archived' AND type48 IS NOT NULL) archived_typed,
    count(*) FILTER (WHERE lifecycle='current' AND type48 IS NOT NULL AND priced) current_typed_priced,
    count(*) FILTER (WHERE lifecycle='current' AND type48 IS NOT NULL AND NOT has_sku) current_no_sku,
    count(*) FILTER (WHERE pub) cards_now,
    count(*) FILTER (WHERE lifecycle='current' AND type48 IS NOT NULL AND NOT pub) current_typed_not_public,
    count(*) FILTER (WHERE NOT pub AND act_typed) p0a_new_cards,
    count(*) FILTER (WHERE NOT pub AND act_typed AND any_abuy) p0a_new_cards_buyable,
    count(*) FILTER (WHERE typ_only) p0b_new_cards_typing_only,
    count(*) FILTER (WHERE typ_act) p0ab_new_cards_typing_plus_activation
  FROM pp GROUP BY 1,2
), sk AS (
  SELECT coalesce(type48,'(untyped)') t, brand,
    count(*) FILTER (WHERE lifecycle='current' AND status='active') skus_active, count(*) FILTER (WHERE lifecycle='current' AND status='held') skus_held,
    count(*) FILTER (WHERE status='archived' OR lifecycle<>'current') skus_archived_or_retired
  FROM ka GROUP BY 1,2
), op AS (
  SELECT type48 t, brand, count(*) options_now, count(*) FILTER (WHERE can_buy) options_buy, count(*) FILTER (WHERE can_quote AND NOT can_buy) options_quote_only
  FROM dpg_catalog.public_option GROUP BY 1,2
), m AS (
  SELECT coalesce(rows.t,sk.t) tx, coalesce(rows.brand,sk.brand) bx, rows.*, sk.skus_active, sk.skus_held, sk.skus_archived_or_retired, op.options_now, op.options_buy, op.options_quote_only
  FROM rows FULL JOIN sk ON sk.t=rows.t AND sk.brand=rows.brand LEFT JOIN op ON op.t=coalesce(rows.t,sk.t) AND op.brand=coalesce(rows.brand,sk.brand)
)
SELECT jsonb_build_object(
  'rows', (SELECT jsonb_agg(to_jsonb(m) - 't' - 'brand' - 'tx' - 'bx' || jsonb_build_object('t',m.tx,'brand',m.bx) ORDER BY m.tx, m.bx) FROM m),
  'totals', (SELECT jsonb_build_object('cards_now',sum(cards_now),'p0a',sum(p0a_new_cards),'p0a_buyable',sum(p0a_new_cards_buyable),'p0b',sum(p0b_new_cards_typing_only),'p0ab',sum(p0ab_new_cards_typing_plus_activation)) FROM rows),
  's_map_check', (SELECT jsonb_build_object('n',count(*),'md5',md5(string_agg(legacy_id||':'||s48, ',' ORDER BY legacy_id))) FROM s),
  'digest_md5', (SELECT md5(string_agg(product_id||':'||et||':'||pub::int||act_typed::int||typ_only::int||typ_act::int, ',' ORDER BY product_id)) FROM pp)
) AS type_brand_matrix;
