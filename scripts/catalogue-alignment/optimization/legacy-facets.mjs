// P1-B: exact legacy label, exact static vocabulary, applicable type. Common
// source labels such as "Kiểu dáng" do not imply a facet outside these types.
const FACETS = Object.freeze([
  { key: 'toilet_outlet_form', label: 'Kiểu thoát', legacy: 'Kiểu thoát', types: ['T01'],
    values: [['thoat_san', 'Thoát sàn'], ['thoat_ngang', 'Thoát ngang']] },
  { key: 'toilet_seat_kind', label: 'Loại nắp', legacy: 'Loại nắp', types: ['T01'],
    values: [['dong_em','Nắp đóng êm'], ['rua_co','Nắp rửa cơ'], ['dien_tu','Nắp điện tử'], ['dong_thuong','Nắp thường']] },
  { key: 'faucet_mounting', label: 'Lắp đặt', legacy: 'Vị trí lắp vòi', types: ['T04.01','T04.04'],
    values: [['tren_chau_ban','Trên chậu / bàn'], ['tren_bon','Trên bồn'], ['gan_tuong','Gắn tường'], ['dat_san','Đặt sàn']] },
  { key: 'faucet_hole_count', label: 'Số lỗ vòi', legacy: 'Số lỗ bắt vòi', types: ['T04.01'],
    values: [['mot_lo','1 lỗ'], ['ba_lo','3 lỗ']] },
  { key: 'showerhead_shape', label: 'Kiểu dáng', legacy: 'Kiểu dáng', types: ['T04.07'],
    values: [['tron','Tròn'], ['vuong','Vuông'], ['chu_nhat','Chữ nhật'], ['hinh_tru','Hình trụ']] },
  { key: 'bath_function', label: 'Tính năng', legacy: 'Tính năng bồn tắm', types: ['T05'],
    values: [['bon_ngam','Bồn ngâm'], ['suc_khi','Massage sục khí']] },
])

const normalized = (v) => typeof v === 'string' ? v.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase() : null
const sha256 = /^[a-f0-9]{64}$/u

export function legacyFacetDictionaryPatches() {
  return [
    { kind: 'attribute_def', label: 'legacy-listing-facets', version: 'ca647-p1b-v1', rows: FACETS.map((f) => ({
      key: { key: f.key }, payload: {
        label_vi: f.label, scope: 'sku', value_type: 'enum', filterable: true,
        enum_values: f.values.map(([value,label_vi]) => ({ value, label_vi })),
      },
    })) },
    { kind: 'attribute_applicability', label: 'legacy-facet-applicability', version: 'ca647-p1b-v1',
      rows: FACETS.flatMap((f) => f.types.map((type48) => ({
        key: { type48, attribute_key: f.key }, payload: { requirement: 'display' },
      }))) },
  ]
}

export function legacyFacetValues({ brand, market, code, type48, exactIdentity, specs, occupiedKeys, legacyId, sourceSha }) {
  if (!['TOTO','INAX'].includes(brand) || market !== 'VN' || !code || exactIdentity !== true ||
      !Number.isSafeInteger(legacyId) || !sha256.test(sourceSha ?? '') || !Array.isArray(occupiedKeys) ||
      !specs || typeof specs !== 'object' || Array.isArray(specs)) return []
  const occupied = new Set(occupiedKeys)
  return FACETS.flatMap((f) => {
    if (!f.types.includes(type48) || occupied.has(f.key)) return []
    const raw = specs[f.legacy]
    const match = f.values.find(([, display]) => normalized(display) === normalized(raw))
    if (!match) return []
    if (f.key === 'faucet_mounting' && ((type48 === 'T04.01' && match[0] === 'tren_bon') ||
        (type48 === 'T04.04' && match[0] === 'tren_chau_ban'))) return []
    return [{
      key: { brand, market, mfr_code: code, attribute_key: f.key, source: 'dpg_legacy' },
      payload: { state: 'known', value_text: match[0], raw_text: raw, evidence: {
        legacy_product_id: legacyId, legacy_label: f.legacy, source_sha256: sourceSha, derivation: 'ca647-p1b-v1',
      } },
    }]
  })
}
