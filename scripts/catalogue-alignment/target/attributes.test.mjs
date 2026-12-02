import { describe, expect, it } from 'vitest'
import { APPLICABILITY, DICTIONARY, ENUMS, SPOUT_ONLY_TITLE, applicabilityRows, attributeOfLabel, dictionaryRows, extractSkuFacts, factFromSpec, parseDimensions, parseLitres, parseMm, parseRange } from '../../../supabase/functions/_shared/catalogue/attributes.mjs'
import { requiredFacts } from '../../../supabase/functions/_shared/catalogue/essentials.mjs'

// Values below are REAL strings from the cached official TOTO / INAX pages (profile of 2026-12-02), including the awkward ones.
describe('attribute dictionary', () => {
  it('has valid keys, typed definitions with units where numeric, and a verified value list for every enum', () => {
    for (const d of DICTIONARY) {
      expect(d.key).toMatch(/^[a-z][a-z0-9_]{1,47}$/)
      expect(['text', 'number', 'boolean', 'enum', 'dimensions', 'range']).toContain(d.value_type)
      if (d.value_type === 'enum') expect(d.enum_values.length).toBeGreaterThan(1)
      if (['number', 'dimensions', 'range'].includes(d.value_type)) expect(d.unit).toBeTruthy()
    }
    expect(new Set(DICTIONARY.map((d) => d.key)).size).toBe(DICTIONARY.length)
    for (const k of Object.keys(ENUMS)) expect(DICTIONARY.find((d) => d.key === k).enum_values.map((e) => e.value)).toEqual(ENUMS[k].map(([v]) => v))
  })
  it('applicability only names defined attributes and valid 48-types; the essential set per type equals the M1 contract (now data)', () => {
    const keys = new Set(DICTIONARY.map((d) => d.key))
    for (const [type48, key, requirement] of APPLICABILITY) { expect(type48).toMatch(/^T\d{2}(\.\d{2})?$/); expect(keys.has(key), key).toBe(true); expect(['essential', 'display', 'optional']).toContain(requirement) }
    const rows = applicabilityRows()
    expect(new Set(rows.map((r) => `${r.key.type48}|${r.key.attribute_key}`)).size).toBe(rows.length) // no duplicate natural key
    const essentialOf = (type48) => new Set(rows.filter((r) => r.payload.requirement === 'essential' && (r.key.type48 === type48 || r.key.type48 === type48.split('.')[0])).map((r) => r.key.attribute_key))
    const M1_TO_KEY = { install_form: 'install_form', rough_in: 'rough_in_mm', seat_kind: 'seat_kind', mounting: 'mounting', dimensions: 'dimensions', water_type: 'water_type', shower_function: 'shower_function' }
    for (const t of ['T01', 'T02', 'T03.01', 'T04.01', 'T04.02', 'T04.03', 'T04.04', 'T05']) expect([...essentialOf(t)].sort(), t).toEqual(requiredFacts(t).map((f) => M1_TO_KEY[f]).sort())
    expect(dictionaryRows()).toHaveLength(DICTIONARY.length)
  })
})

describe('value parsers', () => {
  it('parseMm reads the millimetre figure and converts cm; no unit or no number is unknown', () => {
    for (const [t, v] of [['305 mm', 305], ['305mm', 305], ['305 (mm)', 305], ['220 mm (Thoát ngang)', 220], ['30 cm', 300], ['Ø145 x 40 (mm)', 40]]) expect(parseMm(t), t).toBe(v)
    for (const t of ['Đang cập nhật', '-', '', '305']) expect(parseMm(t), t).toBeNull()
  })
  it('parseDimensions keeps tagged axes, uses axis words only when stated, otherwise stores ordered values; never guesses', () => {
    expect(parseDimensions('L709 x W380 x H645 (mm)')).toEqual({ unit: 'mm', length: 709, width: 380, height: 645 })
    expect(parseDimensions('L728 x W391 x H684 mm')).toEqual({ unit: 'mm', length: 728, width: 391, height: 684 })
    expect(parseDimensions('750D x 1700W x 558H mm')).toEqual({ unit: 'mm', depth: 750, width: 1700, height: 558 })
    expect(parseDimensions('728 x 396 x 724 (mm) (Dài x Rộng x Cao)')).toEqual({ unit: 'mm', length: 728, width: 396, height: 724 })
    expect(parseDimensions('380 x 173 x 380 (mm) (Rộng x Cao x Sâu)')).toEqual({ unit: 'mm', width: 380, height: 173, depth: 380 })
    expect(parseDimensions('220 x 188 (mm) (Rộng x Cao)')).toEqual({ unit: 'mm', width: 220, height: 188 })
    expect(parseDimensions('323mm x 146mm')).toEqual({ unit: 'mm', values: [323, 146] }) // no axis words: order is kept, nothing is assigned
    expect(parseDimensions('Ø145 x 40 (mm)')).toEqual({ unit: 'mm', values: [145, 40] })
    expect(parseDimensions('700 x 380 x 780', 'Kích thước (D x R x C)')).toBeNull() // no unit stated anywhere: not assumed
    for (const t of ['220 mm', '-', 'Đang cập nhật', 'L709 x L710 (mm)']) expect(parseDimensions(t), t).toBeNull()
  })
  it('parseRange handles every separator and unit seen, converts kPa and bar to MPa, and a bare value is a point range', () => {
    for (const t of ['0.05 ~ 1.0 MPa', '0.05 ~ 1.0 Mpa', '0.05 – 1.0 MPa', '0.05 MPa - 1.0 MPa', '0.05 MPa ~ 1.0 MPa (Vận hành mượt mà và ổn định dưới mọi áp lực công trình)']) expect(parseRange(t), t).toEqual({ min: 0.05, max: 1, unit: 'MPa' })
    expect(parseRange('100 ~ 500 kPa')).toEqual({ min: 0.1, max: 0.5, unit: 'MPa' })
    expect(parseRange('1 ~ 5 bar')).toEqual({ min: 0.1, max: 0.5, unit: 'MPa' })
    expect(parseRange('0.05 MPa')).toEqual({ min: 0.05, max: 0.05, unit: 'MPa' })
    expect(parseRange('-')).toBeNull()
    expect(parseRange('áp lực thường')).toBeNull()
  })
  it('parseLitres reads dual and single flush volumes as an order-free range and ignores flow rates and Vietnamese words', () => {
    for (const [t, min, max] of [['4.5/3L', 3, 4.5], ['4.5L/3L', 3, 4.5], ['4.8L', 4.8, 4.8], ['3.8/3L', 3, 3.8], ['4.5/3.0 (L)', 3, 4.5], ['3L/4.5L', 3, 4.5], ['0.5 L', 0.5, 0.5], ['3L/6L', 3, 6],
      ['Xả nhấn kép (Dual Flush): 4.5L (đại) / 3.0L (tiểu) siêu tiết kiệm', 3, 4.5], ['Xả nhấn 2 mức siêu tiết kiệm nước linh hoạt:\u00a0 4.0L / 6.0L.', 4, 6], ['5.5L - Tối ưu hóa hiệu suất xả rửa trong một lần gạt duy nhất', 5.5, 5.5]]) expect(parseLitres(t), t).toEqual({ min, max, unit: 'L' })
    for (const t of ['2L/phút', '12L/min', 'Hệ thống 3 lớp', '-', 'Đang cập nhật']) expect(parseLitres(t), t).toBeNull()
  })
})

describe('spec lines to facts', () => {
  it('maps the labels the manufacturers use to attributes with typed values, raw text and unit', () => {
    expect(factFromSpec('Tâm xả', '305 (mm)')).toEqual({ key: 'rough_in_mm', raw_text: '305 (mm)', value_num: 305, value_unit: 'mm' })
    expect(factFromSpec('Lượng nước xả', '4.5/3L')).toMatchObject({ key: 'flush_volume', value_json: { min: 3, max: 4.5, unit: 'L' }, value_unit: 'L' })
    expect(factFromSpec('Áp lực nước', '0.05 ~ 1.0 MPa')).toMatchObject({ key: 'water_pressure', value_json: { min: 0.05, max: 1, unit: 'MPa' } })
    expect(factFromSpec('Lưu lượng nước', '2L/phút')).toMatchObject({ key: 'flow_rate_l_min', value_num: 2, value_unit: 'L/min' })
    expect(factFromSpec('Lưu lượng nước', '4.9L/m tại áp suất 0.55 MPa')).toMatchObject({ value_num: 4.9 })
    expect(factFromSpec('Trọng lượng', '11kg.')).toMatchObject({ key: 'weight_kg', value_num: 11 })
    expect(factFromSpec('Dung tích', '229L')).toMatchObject({ key: 'capacity_l', value_num: 229 })
    expect(factFromSpec('Đường kính', 'Ø145 x 40 (mm)')).toMatchObject({ key: 'diameter_mm', value_num: 145 })
    expect(factFromSpec('Hệ thống xả', 'Torrnado')).toMatchObject({ key: 'flush_system', value_text: 'Tornado', raw_text: 'Torrnado' })
    expect(factFromSpec('Hệ thống xả', 'Tornado Hybrid')).toMatchObject({ value_text: 'Tornado Hybrid' })
    expect(factFromSpec('Nguồn điện', '220V, 50/60Hz')).toMatchObject({ key: 'power_supply', value_text: '220V, 50/60Hz' })
    expect(factFromSpec('Màu sắc', '#W: Trắng')).toMatchObject({ key: 'color_finish', value_text: 'Trắng', raw_text: '#W: Trắng' })
    expect(factFromSpec('Kích thước (D x R x C)', '728 x 396 x 724 mm')).toMatchObject({ key: 'dimensions', value_json: { length: 728, width: 396, height: 724 } })
  })
  it('leaves prose, placeholders, unmapped and wrong-object labels unknown instead of guessing', () => {
    expect(factFromSpec('Hệ thống xả', 'Hệ thống Siphon xoáy hút mạnh mẽ, tạo lực hút và dòng xoáy kép đồng thời cuốn trôi hoàn toàn')).toBeNull()
    expect(factFromSpec('Chất liệu', '- Van điều khiển bằng sứ có độ bền cao, chống rò rỉ nước\n- Chất liệu đồng mạ')).toBeNull()
    expect(factFromSpec('Kích thước', 'Đang cập nhật')).toBeNull()
    expect(factFromSpec('Áp lực nước', '-')).toBeNull()
    expect(factFromSpec('Kích thước nắp rửa (D x R x C)', '500 x 400 x 150 mm')).toBeNull() // a different object than the toilet
    expect(factFromSpec('Chất liệu & Bề mặt', 'Sứ cao cấp')).toBeNull() // compound INAX label: prose, not mapped
    expect(attributeOfLabel('Thương hiệu')).toBeNull()
    expect(attributeOfLabel('Kích thước bồn cầu (D x R x C)')).toBe('dimensions')
  })
})

describe('SKU facts', () => {
  const ev = { source_document_id: 7, url: 'https://vn.toto.com/ms885dw25/' }
  const toilet = { brand: 'TOTO', mfr_code: 'MS885DW25#XW', type48: 'T01', title: 'Bàn cầu 1 khối kèm nắp rửa điện tử WASHLET', specs: [['Tâm xả', '305 (mm)'], ['Hệ thống xả', 'Tornado'], ['Lượng nước xả', '4.5/3L'], ['Chất liệu', 'Sứ'], ['Lưu ý', 'Bao gồm phụ kiện']], dimensions: 'L722 x W386 x H546 (mm)', evidence: ev }
  const by = (rows, key) => rows.find((r) => r.key.attribute_key === key)
  it('produces typed, evidenced official-page values for the applicable attributes of a toilet', () => {
    const rows = extractSkuFacts(toilet)
    expect(rows.every((r) => r.key.brand === 'TOTO' && r.key.mfr_code === 'MS885DW25#XW' && r.key.source === 'official_page')).toBe(true)
    expect(by(rows, 'install_form').payload).toMatchObject({ state: 'known', value_text: 'mot_khoi' })
    expect(by(rows, 'rough_in_mm').payload).toMatchObject({ state: 'known', value_num: 305, value_unit: 'mm', raw_text: '305 (mm)', evidence: { source_document_id: 7, labels: ['Tâm xả'] } })
    expect(by(rows, 'dimensions').payload).toMatchObject({ value_json: { length: 722, width: 386, height: 546 }, evidence: { labels: ['sku.dimensions'] } })
    expect(by(rows, 'flush_volume').payload.value_json).toEqual({ min: 3, max: 4.5, unit: 'L' })
    expect(by(rows, 'material').payload.value_text).toBe('Sứ')
    expect(by(rows, 'mounting')).toBeUndefined() // not applicable to a toilet
    expect(rows.filter((r) => r.payload.state === 'conflict')).toHaveLength(0)
  })
  it('a wall-hung toilet states "not applicable" for the rough-in with its evidence instead of leaving a hole', () => {
    const rows = extractSkuFacts({ ...toilet, title: 'Bàn cầu treo tường', specs: [['Hệ thống xả', 'Tornado']], dimensions: null })
    expect(by(rows, 'install_form').payload.value_text).toBe('treo_tuong')
    expect(by(rows, 'rough_in_mm').payload).toMatchObject({ state: 'unknown', evidence: { not_applicable: true, reason: 'wall_hung_has_no_floor_rough_in' } })
  })
  it('"thông minh" is a feature: it only decides the form when no structural form is stated; structural forms that disagree are a conflict', () => {
    expect(by(extractSkuFacts({ ...toilet, title: 'Bàn cầu 1 khối thông minh' }), 'install_form').payload.value_text).toBe('mot_khoi')
    expect(by(extractSkuFacts({ ...toilet, title: 'Bàn cầu thông minh Neorest' }), 'install_form').payload.value_text).toBe('thong_minh')
    expect(by(extractSkuFacts({ ...toilet, title: 'Bàn cầu 1 khối treo tường' }), 'install_form').payload).toMatchObject({ state: 'conflict', value_text: 'mot_khoi; treo_tuong' })
  })
  it('seat class by functional precedence; basin mounting conflicts are explicit; faucets and showers use their own attributes', () => {
    const seat = extractSkuFacts({ brand: 'TOTO', mfr_code: 'TCF6631', type48: 'T02', title: 'Nắp rửa điện tử đóng êm WASHLET', specs: [['Nguồn điện', '220V']] })
    expect(by(seat, 'seat_kind').payload.value_text).toBe('dien_tu')
    expect(by(seat, 'power_supply').payload.value_text).toBe('220V')
    const basin = extractSkuFacts({ brand: 'TOTO', mfr_code: 'LW100', type48: 'T03.01', title: 'Chậu lavabo đặt bàn', specs: [['Kích thước', '323mm x 146mm']] })
    expect(by(basin, 'mounting').payload.value_text).toBe('dat_ban')
    expect(by(basin, 'dimensions').payload.value_json).toEqual({ unit: 'mm', values: [323, 146] })
    expect(by(extractSkuFacts({ brand: 'TOTO', mfr_code: 'LW101', type48: 'T03.01', title: 'Chậu lavabo đặt bàn âm bàn' }), 'mounting').payload).toMatchObject({ state: 'conflict' })
    expect(by(extractSkuFacts({ brand: 'TOTO', mfr_code: 'TX1', type48: 'T04.01', title: 'Vòi chậu cảm ứng nóng lạnh' }), 'water_type').payload.value_text).toBe('cam_ung')
    expect(by(extractSkuFacts({ brand: 'INAX', mfr_code: 'BFV-1', type48: 'T04.02', title: 'Bộ sen cây tắm nhiệt độ âm tường' }), 'shower_function').payload.value_text).toBe('nhiệt độ; âm tường; cây')
  })
  it('two different spec lines for one attribute are an explicit conflict with both texts kept; identical lines are one fact; no type means no facts', () => {
    const both = extractSkuFacts({ ...toilet, specs: [['Tâm xả', '305 mm'], ['Tâm xả', '220 mm']], dimensions: null })
    expect(by(both, 'rough_in_mm').payload).toMatchObject({ state: 'conflict', evidence: { candidates: 2 } })
    expect(by(both, 'rough_in_mm').payload.raw_text).toBe('305 mm | 220 mm')
    const same = extractSkuFacts({ ...toilet, specs: [['Tâm xả', '305 mm'], ['Tâm xả', '305 (mm)']], dimensions: null })
    expect(by(same, 'rough_in_mm').payload).toMatchObject({ state: 'known', value_num: 305 })
    expect(extractSkuFacts({ ...toilet, type48: null })).toEqual([])
  })
})

describe('M2.2 fixes measured on the TEST catalogue (2026-12-02)', () => {
  const basinOf = (title) => extractSkuFacts({ brand: 'TOTO', mfr_code: 'LW1', type48: 'T03.01', title }).find((r) => r.key.attribute_key === 'mounting')?.payload
  it('English axis words (INAX sku.dimensions) are read as stated; a zero axis or a repeated different axis is no value', () => {
    expect(parseDimensions('Depth 475mm, Height 270mm, Width 566mm')).toEqual({ unit: 'mm', depth: 475, height: 270, width: 566 })
    expect(parseDimensions('Depth 754mm, Height 545mm, Width 1504mm')).toEqual({ unit: 'mm', depth: 754, height: 545, width: 1504 })
    expect(parseDimensions('Depth 47.5cm, Height 27cm, Width 56.6cm')).toEqual({ unit: 'mm', depth: 475, height: 270, width: 566 })
    expect(parseDimensions('Depth 100mm, Height 0mm, Width 100mm')).toBeNull() // the source does not state the height
    expect(parseDimensions('Depth 100mm, Depth 120mm')).toBeNull()
    expect(parseDimensions('Depth 100mm')).toBeNull() // one axis is not a dimension set
  })
  it('semi-recessed ("bán âm bàn") is not also recessed; "để bàn" and "đặt trên bàn" are counter-top; two real classes still conflict', () => {
    expect(basinOf('Chậu bán âm bàn')).toMatchObject({ state: 'known', value_text: 'ban_am' })
    expect(basinOf('Chậu rửa lavabo đặt trên bàn L1616C')).toMatchObject({ state: 'known', value_text: 'dat_ban' })
    expect(basinOf('Lavabo để bàn đá cao cấp L1704 hình tròn')).toMatchObject({ state: 'known', value_text: 'dat_ban' })
    expect(basinOf('Chậu âm bàn L2000')).toMatchObject({ state: 'known', value_text: 'am_ban' })
    expect(basinOf('Chậu lavabo đặt bàn âm bàn')).toMatchObject({ state: 'conflict' })
  })
  it('a legacy source keeps its own source on every row (official_page stays the default)', () => {
    const legacy = extractSkuFacts({ brand: 'INAX', mfr_code: 'AC-1', type48: 'T01.01', title: 'Bồn cầu 1 khối', specs: [['Tâm xả', '300mm']], source: 'dpg_legacy', evidence: { source: 'dpg_legacy', legacy_product_id: 7 } })
    expect(legacy.find((r) => r.key.attribute_key === 'rough_in_mm')).toMatchObject({ key: { source: 'dpg_legacy' }, payload: { state: 'known', value_num: 300, evidence: { legacy_product_id: 7, labels: ['Tâm xả'] } } })
    expect(legacy.every((r) => r.key.source === 'dpg_legacy')).toBe(true)
    expect(extractSkuFacts({ brand: 'INAX', mfr_code: 'AC-1', type48: 'T01.01', specs: [['Tâm xả', '300mm']] }).every((r) => r.key.source === 'official_page')).toBe(true)
  })
  it('a stated range is never reduced to one of its ends: parseMm is null, the fact is an explicit unknown with the stated text and the reason', () => {
    for (const t of ['250-300mm', '120 ~ 155 mm', '295 ~ 315mm', '250 – 300 (mm)']) expect(parseMm(t), t).toBeNull()
    expect(factFromSpec('Tâm xả', '250-300mm')).toEqual({ key: 'rough_in_mm', raw_text: '250-300mm', state: 'unknown', reason: 'range_not_modelled' })
    const rows = extractSkuFacts({ brand: 'INAX', mfr_code: 'AC-1', type48: 'T01.01', specs: [['Tâm xả', '250-300mm']] })
    expect(rows.find((r) => r.key.attribute_key === 'rough_in_mm').payload).toEqual({ state: 'unknown', raw_text: '250-300mm', evidence: { labels: ['Tâm xả'], reason: 'range_not_modelled' } })
    expect(factFromSpec('Tâm xả', '305 mm')).toMatchObject({ value_num: 305 })
    expect(factFromSpec('Tâm xả', '305 mm').state).toBeUndefined()
  })
  it('D02: a bath spout (T04.04) whose manufacturer title names no shower is an evidenced not-applicable shower function; every combination keeps its requirement', () => {
    const sf = (title, type48 = 'T04.04', specs = []) => extractSkuFacts({ brand: 'TOTO', mfr_code: 'X', type48, title, specs }).find((r) => r.key.attribute_key === 'shower_function')?.payload
    for (const t of ['Vòi xả bồn', 'Vòi xả bồn GB', 'Vòi xả bồn ZL', 'Vòi xả bồn tắm GT']) expect(sf(t), t).toMatchObject({ state: 'unknown', evidence: { not_applicable: true, reason: 'spout_only_has_no_shower_outlet', basis: 'official_title', title: t } })
    for (const t of ['Vòi xả bồn nóng lạnh kèm sen tắm GC (4 lỗ)', 'Sen cây nhiệt độ kèm vòi xả bồn']) expect(sf(t), t).toMatchObject({ state: 'known' })
    expect(sf('Vòi xả bồn tắm TBP02202A kèm sen tắm ZL (4 lỗ)')?.evidence?.not_applicable).toBeUndefined() // a combination with a shower is never marked not applicable
    expect(sf('Vòi bồn tắm 3 lỗ')).toBeUndefined() // not the strict spout form: the requirement stays and the gap is reported
    expect(sf('Vòi xả bồn GB', 'T04.02')).toBeUndefined() // only the spout type
    expect(sf('Vòi xả bồn GB', 'T04.04', [['Chế độ', 'Nóng lạnh']])).toMatchObject({ state: 'known' }) // a stated value is never replaced by the rule
    expect(SPOUT_ONLY_TITLE.test('Vòi xả bồn kèm sen')).toBe(false)
  })
})
