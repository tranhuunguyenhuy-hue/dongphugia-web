// Listing v1.0.1. Separate the supported axes in the existing compound facts
// without changing their original text, source or applicability.
const FACETS = Object.freeze({
  water_temperature: {
    label: 'Nguồn nước',
    types: ['T04.01', 'T04.02', 'T04.03', 'T04.04'],
    values: { nong_lanh: 'Nóng lạnh', lanh: 'Lạnh', nhiet_do: 'Nhiệt độ' },
  },
  faucet_control: {
    label: 'Điều khiển',
    types: ['T04.01', 'T04.02', 'T04.03', 'T04.04'],
    values: { cam_ung: 'Cảm ứng', can_gat: 'Cần gạt', nut_nhan: 'Nút nhấn', tay_van: 'Tay vặn' },
  },
  shower_installation: {
    label: 'Lắp đặt',
    types: ['T04.02', 'T04.04'],
    values: { cay: 'Cây', am_tuong: 'Âm tường', gan_tuong: 'Gắn tường', dat_san: 'Đặt sàn' },
  },
})

const valueToken = (text) => text.normalize('NFD').replace(/\p{Mark}/gu, '').toLowerCase()
  .replace(/đ/g, 'd').trim().replace(/\s+/gu, '_')
const acceptedInput = (type) => type === 'T04.01' ? 'water_type'
  : ['T04.02', 'T04.03', 'T04.04'].includes(type) ? 'shower_function' : null

export function normalizeTechnicalFacets(type48, facts) {
  const key = acceptedInput(type48)
  if (!key) return {}
  const input = facts.filter((fact) => fact.attribute_key === key)
  if (input.some((fact) => fact.state === 'conflict' || fact.state === 'not_applicable')) return {}
  const known = input.filter((fact) => fact.state === 'known' && typeof fact.value_text === 'string')
  if (!known.length) return {}
  const tokens = new Set(known.flatMap(({ value_text }) => value_text.split(';').map(valueToken)))
  const output = {}
  for (const [facet, config] of Object.entries(FACETS)) {
    if (!config.types.includes(type48)) continue
    const matches = [...tokens].filter((token) => Object.hasOwn(config.values, token))
    if (matches.length === 1) output[facet] = matches[0]
  }
  return output
}

export function facetDictionaryPatches() {
  return [
    { kind: 'attribute_def', label: 'listing-compound-facet-axes', version: 'ca647-p1a-v1', rows: Object.entries(FACETS).map(([key, config]) => ({
      key: { key }, payload: {
        label_vi: config.label, scope: 'sku', value_type: 'enum', filterable: true,
        enum_values: Object.entries(config.values).map(([value, label_vi]) => ({ value, label_vi })),
      },
    })) },
    { kind: 'attribute_applicability', label: 'listing-type-facet-applicability', version: 'ca647-p1a-v1', rows: Object.entries(FACETS).flatMap(([key, config]) =>
      config.types.map((type48) => ({ key: { type48, attribute_key: key }, payload: { requirement: 'display' } }))) },
  ]
}

const SOURCES = ['official_pdf', 'official_page', 'editorial_verified', 'dpg_legacy']

// Inputs are one exact SKU with original facts and all occupied destination keys
// (including conflict, unknown and N/A). Do not overwrite any occupied key.
export function technicalFacetValueRows({ brand, market, mfr_code, type48, facts, occupiedKeys }) {
  if (!['TOTO', 'INAX'].includes(brand) || market !== 'VN' || !mfr_code || !Array.isArray(occupiedKeys)) return []
  const occupied = new Set(occupiedKeys)
  const tokens = normalizeTechnicalFacets(type48, facts)
  const rows = []
  for (const [attribute_key, value_text] of Object.entries(tokens)) {
    if (occupied.has(attribute_key)) continue
    const sourceFacts = facts.filter((fact) => fact.attribute_key === acceptedInput(type48) && fact.state === 'known'
      && SOURCES.includes(fact.source) && /^[0-9]+$/.test(String(fact.id))
      && typeof fact.value_text === 'string' && fact.value_text.split(';').map(valueToken).includes(value_text))
      .sort((a, b) => SOURCES.indexOf(a.source) - SOURCES.indexOf(b.source) || String(a.id).localeCompare(String(b.id)))
    if (!sourceFacts.length) continue
    const first = sourceFacts[0]
    rows.push({
      key: { brand, market, mfr_code, attribute_key, source: first.source },
      payload: {
        state: 'known', value_text, raw_text: first.value_text,
        evidence: { derivation: 'ca647-p1a-v1', input_key: first.attribute_key, input_fact_ids: sourceFacts.map((fact) => String(fact.id)) },
      },
    })
  }
  return rows
}
