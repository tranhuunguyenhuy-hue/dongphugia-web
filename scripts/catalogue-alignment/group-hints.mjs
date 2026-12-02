// Project CA (#618): coverage-reporting HINT that places an official item in one of the legacy DPG sanitary groups
// (dpg_app.subcategories slugs) using the manufacturer's OWN wording (INAX site section / type label, TOTO item title).
// It only feeds the evidence-matrix denominators. It is not a taxonomy assignment and never reaches Listing or PDP.

const RULES = [
  // order matters: the first matching rule wins
  ['bon-tieu', /tiểu|urinal/i],
  ['bon-tam', /bồn tắm|vòi xả bồn|bathtub/i],
  ['nap-bon-cau', /^(nắp|washlet|eco ?washer|đế washlet)|nắp rửa (điện tử|cơ)(?!.*bàn cầu)|^bệ ngồi/i],
  ['phu-kien-bon-cau', /mặt nạ xả|két nước|van xả bồn cầu/i],
  ['bon-cau', /bàn cầu|bồn cầu|neorest|toilet/i],
  ['voi-rua-chen', /vòi bếp|kitchen/i],
  ['voi-chau', /vòi (chậu|lavabo|cảm ứng|gắn tường|nóng lạnh|lạnh|nước|gật gù|bán tự)|bộ điều khiển vòi|faucet/i],
  ['lavabo', /chậu|lavabo|basin|chân chậu|bộ xả nhấn|cổ thoát/i],
  ['sen-tam', /sen|van (gật gù|chuyển|điều|âm tường|khóa)|thanh trượt|cút nối|bộ chuyển hướng|đầu nối|shower/i],
  ['phu-kien-phong-tam', /thanh (vắt|treo|vịn|tay vịn)|tay vịn|móc|lô (giấy|xà|bàn)|kệ|gương|ga thoát|thoát sàn|vòng treo|hộp giấy|xà (bông|phòng)|bàn chải|vòi xịt|dây xịt|sấy tay|giá để|tủ âm|bộ cọ|tay nắm|phụ kiện|accessor/i],
  ['phu-kien-bon-cau', /két nước|van xả|ống (thải|xả)|bích|chữ p/i],
]

const INAX_SECTION = {
  toilet: 'bon-cau', 'shower-toilet': 'nap-bon-cau', basin: 'lavabo', 'bathroom-faucet': 'voi-chau', 'kitchent-faucet': 'voi-rua-chen',
  shower: 'sen-tam', bathtub: 'bon-tam', urinal: 'bon-tieu', accessories: 'phu-kien-phong-tam', 'bidet-sanitary-ware': 'phu-kien-phong-tam',
}

export function groupHint(record) {
  if (record.brand === 'INAX' && record.site_section && INAX_SECTION[record.site_section]) return INAX_SECTION[record.site_section]
  const words = [record.name, record.type_label].filter(Boolean).join(' ')
  for (const [group, re] of RULES) if (re.test(words)) return group
  return '(unclassified)'
}
