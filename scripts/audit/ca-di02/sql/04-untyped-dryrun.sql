-- CA-DI02 #647 · 04 untyped dry-run classification. READ-ONLY, TEST only. No writes; hints are NOT assignments.
-- Ports officialType48() RULES from supabase/functions/_shared/catalogue/taxonomy-48.mjs (sha256 3aae0833...) verbatim to PostgreSQL ~* (first match wins).
-- Confidence: A = official_title and display_name hints agree on a finished-product type; B = one name yields a hint, or a T10 part hint
-- (part words must START the title per rule design); C = no hint or disagreement → evidence review. Commercial class from latest B01 price_version.
-- Executed form: ordered rule table r(ord,rx,t48), first match by ord. Output: docs/project-ca/audit-ca-di02/out/04-untyped-dryrun.json (digest 74343c46c2a9295758717bf375a95644).
WITH base AS (
  SELECT p.id product_id, p.brand, p.kind, p.source_document_id, normalize(p.official_title,NFC) t, normalize(coalesce(p.display_name,''),NFC) d
  FROM dpg_catalog.product p WHERE p.lifecycle='current' AND p.type48 IS NULL
), r AS (
  SELECT * FROM (VALUES
  (1,'vòi bếp|chậu (rửa )?bếp|kitchen','OUT_OF_SCOPE_KITCHEN'),(2,'^(thân (bồn|bàn) cầu|phần bệ ngồi)','T10.01'),(3,'^nắp két','T10.03'),(4,'^két','T10.02'),(5,'^(mặt nạ xả|nút nhấn|tay gạt)','T10.05'),
  (6,'^(van (gật gù|điều chỉnh|chuyển hướng|nhiệt|ổn nhiệt)|bộ chuyển hướng|bộ điều khiển sen|bảng điều khiển sen|củ sen)','T04.03'),(7,'^đế washlet','T10.16'),(8,'^(van xả|bộ xả(?! nhấn))','T10.04'),
  (9,'^(ống thải|bộ ống|xi ?phông|siphon|bộ thoát|cổ thoát|bộ xả nhấn)|chữ p','T10.07'),(10,'^(thoát sàn|ga thoát|phễu thoát)','T10.08'),
  (11,'^(hộp âm|phụ kiện âm tường|van âm tường|van sen vòi âm tường|van dừng kèm phụ kiện âm tường|thân van|bộ trộn âm tường|tủ âm tường)','T10.13'),(12,'^(thanh trượt|gác sen|cút nối|giá treo sen|đế sen)','T10.11'),
  (13,'^dây (cấp|dẫn)','T10.10'),(14,'^van (cấp|khóa|góc|chặn)','T10.09'),(15,'^(chân chậu|chân lavabo|giá đỡ)','T10.06'),(16,'^(bộ nguồn|adapter|dây điện)','T10.14b'),(17,'^(bộ điều khiển|cảm biến|bo mạch|remote)','T10.14a'),
  (18,'vách ngăn tiểu','T08.09'),(19,'bồn tiểu|tiểu nam|tiểu nữ|urinal','T06.01'),(20,'vòi (rửa )?bidet','T04.05'),(21,'bidet|chậu rửa vệ sinh','T06.02'),(22,'vòi xịt|dây xịt|vòi rửa vệ sinh','T04.06'),
  (23,'vòi xả bồn|sen vòi bồn tắm|vòi bồn tắm','T04.04'),(24,'bồn tắm','T05'),(25,'^(nắp|washlet|eco ?washer|bệ ngồi)','T02'),(26,'bàn cầu|bồn cầu|neorest|toilet','T01'),(27,'tay sen|bát sen|sen tay|đầu sen','T04.07'),
  (28,'^sen vòi đơn|lavatory faucet','T04.01'),(29,'sen cây|bộ sen|sen tắm|cây sen|sen âm tường|sen gắn tường','T04.02'),(30,'vòi (chậu|lavabo|cảm ứng|gắn tường|nóng lạnh|lạnh|nước|gật gù|bán tự|cổ cao|tự động)','T04.01'),
  (31,'bộ tủ chậu|tủ chậu','T03.03'),(32,'tủ lavabo','T03.02'),(33,'chậu|lavabo|basin','T03.01'),(34,'tủ gương','T07.02'),(35,'gương','T07.01'),(36,'sấy tay','T09'),(37,'bộ phụ kiện','T08.10'),
  (38,'tay vịn|thanh vịn','T08.07'),(39,'thanh (vắt|treo)|vòng treo|giá (treo|để) khăn|giá khăn','T08.01'),(40,'móc','T08.02'),(41,'giấy','T08.04'),(42,'xà (bông|phòng)|bình (xà|dung dịch)','T08.06'),
  (43,'bàn chải|cọ vệ sinh|cốc','T08.05'),(44,'kệ|giá (kính|để đồ)','T08.03'),(45,'ghế','T08.08'),(46,'thùng rác','T08.12'),(47,'^(gioăng|đệm|ron|đầu nối)','T10.15'),(48,'^(ốp|miếng ốp|nắp chụp|vít|bản lề)','T10.16')
  ) x(ord,rx,t48)
), h AS (
  SELECT b.*, (SELECT t48 FROM r WHERE b.t ~* r.rx ORDER BY ord LIMIT 1) h_title, (SELECT t48 FROM r WHERE b.d<>'' AND b.d ~* r.rx ORDER BY ord LIMIT 1) h_display FROM base b
), u AS (
  SELECT h.product_id, h.brand, h.kind, h.h_title, h.h_display,
   (SELECT d.authority FROM dpg_catalog.source_document d WHERE d.id=h.source_document_id) auth,
   bool_or(EXISTS (SELECT 1 FROM dpg_catalog.price pr WHERE pr.sku_id=s.id AND pr.status='valid')) priced,
   bool_or(EXISTS (SELECT 1 FROM dpg_catalog.media m WHERE (m.sku_id=s.id OR (m.product_id=h.product_id AND m.sku_id IS NULL)) AND m.status IN ('selected','candidate') AND m.role IN ('photo','option') AND coalesce(m.kind,'photo') IN ('photo','detail','listing_derivative')
      AND ((coalesce(m.storage_ref LIKE 'bunny:dpg-media-staging:%' AND m.verified,false) AND m.status='selected') OR (NOT coalesce(m.storage_ref LIKE 'bunny:dpg-media-staging:%' AND m.verified,false) AND m.url LIKE 'https://dpg-products.b-cdn.net/%')))) media_ok,
   max((SELECT pv.website_status FROM dpg_catalog.price_version pv WHERE pv.sku_id=s.id ORDER BY pv.observed_at DESC, pv.id DESC LIMIT 1)) ws
  FROM h LEFT JOIN dpg_catalog.sku s ON s.product_id=h.product_id
  GROUP BY h.product_id, h.brand, h.kind, h.h_title, h.h_display, h.source_document_id
), c AS (
  SELECT *, coalesce(h_title,h_display) hint,
   CASE WHEN h_title IS NOT NULL AND h_title=h_display AND h_title !~ '^T10' THEN 'A'
        WHEN coalesce(h_title,h_display) IS NOT NULL AND (h_title IS NULL OR h_display IS NULL OR h_title=h_display) THEN 'B'
        ELSE 'C' END conf
  FROM u
)
SELECT jsonb_build_object(
 'population', (SELECT count(*) FROM c),
 'by_conf_brand', (SELECT jsonb_object_agg(k,n) FROM (SELECT conf||'|'||brand k,count(*) n FROM c GROUP BY 1) q),
 'by_hint_brand', (SELECT jsonb_object_agg(k,n) FROM (SELECT coalesce(hint,'(none)')||'|'||brand k,count(*) n FROM c GROUP BY 1) q),
 'by_hint_conf', (SELECT jsonb_object_agg(k,n) FROM (SELECT coalesce(hint,'(none)')||'|'||conf k,count(*) n FROM c GROUP BY 1) q),
 'disagree_title_display', (SELECT count(*) FROM c WHERE h_title IS NOT NULL AND h_display IS NOT NULL AND h_title<>h_display),
 'by_conf_commercial', (SELECT jsonb_object_agg(k,n) FROM (SELECT conf||'|priced='||priced||'|ws='||coalesce(ws,'none')||'|media='||media_ok k,count(*) n FROM c GROUP BY 1) q),
 'by_authority', (SELECT jsonb_object_agg(k,n) FROM (SELECT coalesce(auth,'none')||'|'||brand k,count(*) n FROM c GROUP BY 1) q),
 'kind', (SELECT jsonb_object_agg(coalesce(kind,'(null)'),n) FROM (SELECT kind,count(*) n FROM c GROUP BY 1) q),
 'digest_md5', (SELECT md5(string_agg(product_id||':'||coalesce(hint,'-')||':'||conf, ',' ORDER BY product_id)) FROM c)
) AS untyped_dryrun;
