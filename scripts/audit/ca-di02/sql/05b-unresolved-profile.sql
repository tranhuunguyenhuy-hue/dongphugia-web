-- CA-DI02 #647 · 05b profile of untyped current Products that no R2 name rule matches (input for rule R3). READ-ONLY, TEST only.
-- Leading-word frequencies only; no titles exported.
WITH r AS (SELECT * FROM (VALUES
  (2,'^(thân (bồn|bàn) cầu|phần bệ ngồi)'),(3,'^nắp két'),(4,'^két'),(5,'^(mặt nạ xả|nút nhấn|tay gạt)'),
  (6,'^(van (gật gù|điều chỉnh|chuyển hướng|nhiệt|ổn nhiệt)|bộ chuyển hướng|bộ điều khiển sen|bảng điều khiển sen|củ sen)'),(7,'^đế washlet'),(8,'^(van xả|bộ xả(?! nhấn))'),
  (9,'^(ống thải|bộ ống|xi ?phông|siphon|bộ thoát|cổ thoát|bộ xả nhấn)|chữ p'),(10,'^(thoát sàn|ga thoát|phễu thoát)'),
  (11,'^(hộp âm|phụ kiện âm tường|van âm tường|van sen vòi âm tường|van dừng kèm phụ kiện âm tường|thân van|bộ trộn âm tường|tủ âm tường)'),(12,'^(thanh trượt|gác sen|cút nối|giá treo sen|đế sen)'),
  (13,'^dây (cấp|dẫn)'),(14,'^van (cấp|khóa|góc|chặn)'),(15,'^(chân chậu|chân lavabo|giá đỡ|giá treo chậu)'),(16,'^(bộ nguồn|adapter|dây điện)'),(17,'^(bộ điều khiển|cảm biến|bo mạch|remote|điều khiển|mạch điện)'),
  (18,'^(động cơ|cụm sấy|quạt)'),(47,'^(gioăng|đệm|ron|đầu nối)'),(48,'^(ốp|miếng ốp|nắp chụp|vít|bản lề|ốc|bộ vít|kẹp|đế cố định|bản đế)'),
  (60,'^(bồn cầu|bàn cầu)(?!.*(của|cho) )'),(61,'^(nắp (bồn|bàn) cầu|nắp rửa|nắp đóng êm|nắp điện tử|washlet|eco ?washer)(?!.*(của|cho) )'),
  (62,'^(chậu (lavabo|rửa mặt|đặt bàn|âm bàn|bán âm|treo tường|dương vành)|lavabo|thân chậu)'),(63,'^(tủ lavabo|bộ tủ chậu|tủ chậu)'),
  (64,'^(vòi (chậu|lavabo|cảm ứng|nóng lạnh|lạnh|gật gù|rửa mặt)|sen vòi đơn)(?!.*(của|cho) )'),(65,'^(sen cây|bộ sen|cây sen)'),
  (66,'^(vòi xả bồn|vòi bồn tắm|sen vòi bồn tắm)'),(67,'^(vòi xịt|vòi rửa vệ sinh)'),(68,'^(tay sen|bát sen|sen tay|đầu sen)(?!.*(của|cho) )'),
  (69,'^(bồn tắm|thân bồn tắm)'),(70,'^(bồn tiểu|tiểu nam|tiểu nữ|thân sứ bồn tiểu)'),(71,'^(bidet|chậu rửa vệ sinh)'),
  (72,'^tủ gương'),(73,'^gương'),(74,'^(giá treo khăn|thanh treo khăn|vòng treo khăn|thanh vắt khăn|giá khăn)'),(75,'^móc (treo|áo)(?! sen)'),
  (76,'^kệ'),(77,'^(hộp đựng giấy|giá (treo|để) giấy|lô giấy|hộp giấy)'),(78,'^(cốc|giá cốc|cọ vệ sinh|giá để cốc)'),(79,'^(bình xà phòng|đĩa (để )?xà phòng|hộp xà phòng|bình đựng xà)'),
  (80,'^(tay vịn|thanh vịn)'),(81,'^ghế tắm'),(82,'^bộ phụ kiện phòng tắm'),(83,'^thùng rác'),(84,'^máy sấy tay')) x(ord,rx)),
u AS (SELECT p.id, p.brand, lower(normalize(p.official_title,NFC)) t,
   EXISTS (SELECT 1 FROM dpg_catalog.sku k JOIN dpg_catalog.price pr ON pr.sku_id=k.id AND pr.status='valid' WHERE k.product_id=p.id) priced
  FROM dpg_catalog.product p WHERE p.lifecycle='current' AND p.type48 IS NULL AND NOT EXISTS (SELECT 1 FROM r WHERE normalize(p.official_title,NFC) ~* r.rx)),
w AS (SELECT id, brand, priced, split_part(t,' ',1)||' '||split_part(t,' ',2) w2, split_part(t,' ',1) w1, (t ~ '(của|cho|dùng cho|dành cho) ') has_parent_ref, (t ~ '(lõi|cartridge|cối|ruột)') core FROM u)
SELECT jsonb_build_object('n',(SELECT count(*) FROM w),'priced',(SELECT count(*) FROM w WHERE priced),'with_parent_reference',(SELECT count(*) FROM w WHERE has_parent_ref),'core_cartridge_words',(SELECT count(*) FROM w WHERE core),
 'top_first_two_words',(SELECT jsonb_object_agg(w2,n) FROM (SELECT w2, count(*) n FROM w GROUP BY 1 ORDER BY 2 DESC LIMIT 45) q),
 'top_first_word',(SELECT jsonb_object_agg(w1,n) FROM (SELECT w1, count(*) n FROM w GROUP BY 1 ORDER BY 2 DESC LIMIT 25) q),
 'by_brand',(SELECT jsonb_object_agg(brand,n) FROM (SELECT brand,count(*) n FROM w GROUP BY 1) q)) unresolved_profile;
