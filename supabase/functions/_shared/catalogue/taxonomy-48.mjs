// Project CA (#618): the approved DPG taxonomy — 10 canonical groups / 48 assignable types — and two crosswalks:
// legacy DPG product types -> 48 types, and official manufacturer wording -> 48 types (assignment HINT for profiling
// and import readiness; DPG owns taxonomy (Roadmap 2.14), the manufacturer does not).
// Source of the list: Design Lab R0.5 contract (#598, "10 canonical groups/48 types"), recovered read-only from
// https://design.dongphugia.vn/patterns/header-live/ on 2026-12-01 because the private archive was not reachable.

export const GROUPS = Object.freeze([
  ['T01', 'Bồn cầu', [['T01', 'Bồn cầu']]],
  ['T02', 'Nắp bồn cầu', [['T02', 'Nắp bồn cầu']]],
  ['T03', 'Chậu rửa & tủ lavabo', [['T03.01', 'Chậu lavabo'], ['T03.02', 'Tủ lavabo'], ['T03.03', 'Bộ tủ chậu']]],
  ['T04', 'Vòi & sen', [['T04.01', 'Vòi lavabo'], ['T04.02', 'Bộ sen tắm'], ['T04.03', 'Củ sen & bộ điều khiển sen'], ['T04.04', 'Vòi xả bồn tắm'], ['T04.05', 'Vòi bidet'], ['T04.06', 'Vòi xịt vệ sinh'], ['T04.07', 'Tay sen & bát sen']]],
  ['T05', 'Bồn tắm', [['T05', 'Bồn tắm']]],
  ['T06', 'Bồn tiểu & bidet', [['T06.01', 'Bồn tiểu'], ['T06.02', 'Chậu rửa vệ sinh (bidet)']]],
  ['T07', 'Gương & tủ gương', [['T07.01', 'Gương phòng tắm'], ['T07.02', 'Tủ gương']]],
  ['T08', 'Phụ kiện phòng tắm', [['T08.01', 'Giá, thanh & vòng treo khăn'], ['T08.02', 'Móc treo'], ['T08.03', 'Kệ phòng tắm'], ['T08.04', 'Giá & hộp giấy vệ sinh'], ['T08.05', 'Đồ đựng dụng cụ vệ sinh'], ['T08.06', 'Bình cấp xà phòng'], ['T08.07', 'Tay vịn phòng tắm'], ['T08.08', 'Ghế tắm'], ['T08.09', 'Vách ngăn tiểu'], ['T08.10', 'Bộ phụ kiện phòng tắm'], ['T08.11', 'Dây phơi phòng tắm'], ['T08.12', 'Thùng rác phòng tắm']]],
  ['T09', 'Máy sấy tay', [['T09', 'Máy sấy tay']]],
  ['T10', 'Phụ tùng & lắp đặt', [['T10.01', 'Thân bồn cầu'], ['T10.02', 'Két nước'], ['T10.03', 'Nắp két nước'], ['T10.04', 'Bộ xả & van xả'], ['T10.05', 'Nút nhấn & tay gạt xả'], ['T10.06', 'Chân & giá đỡ lavabo'], ['T10.07', 'Bộ thoát & ống thải thiết bị'], ['T10.08', 'Thoát sàn'], ['T10.09', 'Van cấp & van khóa'], ['T10.10', 'Dây dẫn nước'], ['T10.11', 'Giá & thanh lắp sen'], ['T10.12', 'Lõi van & chi tiết điều khiển cơ'], ['T10.13', 'Hộp & phụ kiện âm tường'], ['T10.14a', 'Bộ điều khiển, cảm biến & bo mạch'], ['T10.14b', 'Bộ nguồn & dây điện'], ['T10.14c', 'Động cơ & cụm sấy'], ['T10.15', 'Gioăng, đệm & chi tiết nối'], ['T10.16', 'Chi tiết cố định & che phủ']]],
])
export const TYPES = Object.freeze(GROUPS.flatMap(([g, , types]) => types.map(([id, label]) => ({ id, label, group: g }))))
export const groupOf = (typeId) => (typeId ? String(typeId).split('.')[0] : null)

// Legacy dpg_app.product_types slug -> 48-type id. null = no single type (generic parts bucket or out of scope).
export const LEGACY_TYPE_TO_48 = Object.freeze({
  'bon-cau-1-khoi': 'T01', 'bon-cau-2-khoi': 'T01', 'bon-cau-treo-tuong': 'T01', 'bon-cau-dat-san': 'T01',
  'nap-dien-tu': 'T02', 'nap-rua-co': 'T02', 'nap-thuong-dong-em': 'T02',
  'lavabo-am-ban': 'T03.01', 'lavabo-ban-am': 'T03.01', 'lavabo-dat-ban': 'T03.01', 'lavabo-duong-vanh': 'T03.01', 'lavabo-treo-tuong': 'T03.01', 'tu-chau': 'T03.02',
  'voi-nong-lanh': 'T04.01', 'voi-lanh': 'T04.01', 'voi-cam-ung': 'T04.01', 'voi-gan-tuong': 'T04.01', 'voi-co-trung': 'T04.01',
  'bo-sen-cay': 'T04.02', 'bo-sen-tam': 'T04.02', 'sen-tam-am-tuong': 'T04.02', 'sen-am-tuong': 'T04.02',
  'cu-sen': 'T04.03', 'voi-bon-tam': 'T04.04', 'voi-xa-bon': 'T04.04', 'voi-xit-ve-sinh': 'T04.06', 'tay-sen': 'T04.07',
  'bon-tam-chan-yem': 'T05', 'bon-tam-dat-san': 'T05', 'bon-tam-xay': 'T05',
  'bon-tieu-nam': 'T06.01', 'bon-tieu-nu': 'T06.01',
  'guong-phong-tam': 'T07.01',
  'thanh-treo-khan': 'T08.01', 'vong-treo-khan': 'T08.01', 'moc-ao': 'T08.02', 'ke-xa-phong': 'T08.03', 'hop-giay-ve-sinh': 'T08.04',
  'lo-ban-chai': 'T08.05', 'hop-xa-phong': 'T08.06', 'thanh-tay-vin': 'T08.07', 'vach-ngan-tieu-nam': 'T08.09', 'bo-phu-kien': 'T08.10',
  'may-say-tay': 'T09',
  'than-bon-cau': 'T10.01', 'ket-nuoc': 'T10.02', 'nap-ket-nuoc': 'T10.03', 'van-xa-tieu': 'T10.04', 'pheu-thoat-san': 'T10.08', 'chan-chau-lavabo': 'T10.06',
  // generic legacy part buckets have no single 48 type: they need per-item assignment
  'phu-kien-bon-cau': null, 'phu-kien-bon-tam': null, 'phu-kien-bon-tieu': null, 'phu-kien-sen-voi': null, 'phu-kien-sen-tam': null,
  'phu-kien-voi': null, 'phu-kien-khac': null, 'phu-kien-phong-tam': null,
  'voi-rua-chen': 'OUT_OF_SCOPE_KITCHEN',
})

// Official wording -> 48-type hint. First match wins; ordered from specific to general.
const RULES = [
  // parts and installation items: only when the item title STARTS with the part word
  ['T10.01', /^(thân (bồn|bàn) cầu|phần bệ ngồi)/i],
  ['T10.03', /^nắp két/i],
  ['T10.02', /^két/i],
  ['T10.05', /^(mặt nạ xả|nút nhấn|tay gạt)/i],
  ['T04.03', /^(van (gật gù|điều chỉnh|chuyển hướng|nhiệt|ổn nhiệt)|bộ chuyển hướng|bộ điều khiển sen|bảng điều khiển sen|củ sen)/i],
  ['T10.16', /^đế washlet/i],
  ['T10.04', /^(van xả|bộ xả(?! nhấn))/i],
  ['T10.07', /^(ống thải|bộ ống|xi ?phông|siphon|bộ thoát|cổ thoát|bộ xả nhấn)|chữ p/i],
  ['T10.08', /^(thoát sàn|ga thoát|phễu thoát)/i],
  ['T10.13', /^(hộp âm|phụ kiện âm tường|van âm tường|van sen vòi âm tường|van dừng kèm phụ kiện âm tường|thân van|bộ trộn âm tường|tủ âm tường)/i],
  ['T10.11', /^(thanh trượt|gác sen|cút nối|giá treo sen|đế sen)/i],
  ['T10.10', /^dây (cấp|dẫn)/i],
  ['T10.09', /^van (cấp|khóa|góc|chặn)/i],
  ['T10.06', /^(chân chậu|chân lavabo|giá đỡ)/i],
  ['T10.14b', /^(bộ nguồn|adapter|dây điện)/i],
  ['T10.14a', /^(bộ điều khiển|cảm biến|bo mạch|remote)/i],
  // finished products
  ['T08.09', /vách ngăn tiểu/i],
  ['T06.01', /bồn tiểu|tiểu nam|tiểu nữ|urinal/i],
  ['T04.05', /vòi (rửa )?bidet/i],
  ['T06.02', /bidet|chậu rửa vệ sinh/i],
  ['T04.06', /vòi xịt|dây xịt|vòi rửa vệ sinh/i],
  ['T04.04', /vòi xả bồn|sen vòi bồn tắm|vòi bồn tắm/i],
  ['T05', /bồn tắm/i],
  ['T02', /^(nắp|washlet|eco ?washer|bệ ngồi)/i],
  ['T01', /bàn cầu|bồn cầu|neorest|toilet/i],
  ['T04.07', /tay sen|bát sen|sen tay|đầu sen/i],
  ['T04.01', /^sen vòi đơn|lavatory faucet/i],
  ['T04.02', /sen cây|bộ sen|sen tắm|cây sen|sen âm tường|sen gắn tường/i],
  ['T04.01', /vòi (chậu|lavabo|cảm ứng|gắn tường|nóng lạnh|lạnh|nước|gật gù|bán tự|cổ cao|tự động)/i],
  ['T03.03', /bộ tủ chậu|tủ chậu/i],
  ['T03.02', /tủ lavabo/i],
  ['T03.01', /chậu|lavabo|basin/i],
  ['T07.02', /tủ gương/i],
  ['T07.01', /gương/i],
  ['T09', /sấy tay/i],
  ['T08.10', /bộ phụ kiện/i],
  ['T08.07', /tay vịn|thanh vịn/i],
  ['T08.01', /thanh (vắt|treo)|vòng treo|giá (treo|để) khăn|giá khăn/i],
  ['T08.02', /móc/i],
  ['T08.04', /giấy/i],
  ['T08.06', /xà (bông|phòng)|bình (xà|dung dịch)/i],
  ['T08.05', /bàn chải|cọ vệ sinh|cốc/i],
  ['T08.03', /kệ|giá (kính|để đồ)/i],
  ['T08.08', /ghế/i],
  ['T08.12', /thùng rác/i],
  ['T10.15', /^(gioăng|đệm|ron|đầu nối)/i],
  ['T10.16', /^(ốp|miếng ốp|nắp chụp|vít|bản lề)/i],
]
const KITCHEN = /vòi bếp|chậu (rửa )?bếp|kitchen/i

/** 48-type hint from official wording. Returns a type id, 'OUT_OF_SCOPE_KITCHEN', or null (unassigned). */
export function officialType48(record) {
  const words = [record.name, record.type_label, record.site_section === 'kitchent-faucet' ? 'vòi bếp' : ''].filter(Boolean).join(' ')
  if (KITCHEN.test(words)) return 'OUT_OF_SCOPE_KITCHEN'
  for (const [type, re] of RULES) if (re.test(words)) return type
  return null
}
