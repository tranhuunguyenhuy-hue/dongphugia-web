// Project CA (#618) M2.2: the typed attribute dictionary of the 10 groups / 48 types and the deterministic extractors that turn the manufacturer's own
// wording (spec lines, title, dimensions) into ACTUAL values with units and evidence. Rules: never invent; keep the original text (raw_text); a value that cannot be
// parsed unambiguously is left UNKNOWN (no row), two different parses of one attribute are an explicit CONFLICT; unit conversions are deterministic (cm, kPa, bar);
// enum keys are normalised Vietnamese manufacturer terms (no translation), so no meaning is added. Pure functions: tested without a database.
import { groupOf } from './taxonomy-48.mjs'

// ---------------------------------------------------------------- enums (verified vocabularies, keys = the manufacturer's Vietnamese term)
export const ENUMS = Object.freeze({
  install_form: [['mot_khoi', 'Một khối'], ['hai_khoi', 'Hai khối'], ['treo_tuong', 'Treo tường'], ['dat_san', 'Đặt sàn'], ['thong_minh', 'Thông minh liền khối']],
  seat_kind: [['dong_em', 'Đóng êm'], ['rua_co', 'Rửa cơ'], ['dien_tu', 'Điện tử'], ['dong_thuong', 'Đóng thường']],
  mounting: [['dat_ban', 'Đặt bàn'], ['am_ban', 'Âm bàn'], ['ban_am', 'Bán âm'], ['duong_vanh', 'Dương vành'], ['duong_ban', 'Dương bàn'], ['treo_tuong', 'Treo tường'], ['chan_lung', 'Chân lửng'], ['dat_san', 'Đặt sàn'], ['goc', 'Góc']],
  water_type: [['nong_lanh', 'Nóng lạnh'], ['lanh', 'Lạnh'], ['cam_ung', 'Cảm ứng'], ['nhiet_do', 'Nhiệt độ']],
})
const enumValues = (k) => ENUMS[k].map(([value, label_vi]) => ({ value, label_vi }))

// ---------------------------------------------------------------- dictionary
const def = (key, label_vi, value_type, extra = {}) => ({ key, label_vi, scope: 'sku', value_type, unit: null, filterable: false, display_order: 100, note: null, ...extra })
export const DICTIONARY = Object.freeze([
  def('install_form', 'Kiểu lắp đặt', 'enum', { enum_values: enumValues('install_form'), filterable: true, display_order: 10 }),
  def('rough_in_mm', 'Tâm xả', 'number', { unit: 'mm', filterable: true, display_order: 11 }),
  def('seat_kind', 'Loại nắp', 'enum', { enum_values: enumValues('seat_kind'), filterable: true, display_order: 10 }),
  def('mounting', 'Kiểu lắp chậu', 'enum', { enum_values: enumValues('mounting'), filterable: true, display_order: 10 }),
  def('water_type', 'Loại nước', 'enum', { enum_values: enumValues('water_type'), filterable: true, display_order: 10 }),
  def('shower_function', 'Chức năng sen', 'text', { filterable: true, display_order: 10, note: 'terms found in the title or specs, joined in order of appearance' }),
  def('dimensions', 'Kích thước', 'dimensions', { unit: 'mm', display_order: 20, note: '{unit, length, width, height, depth} when axes are tagged, else {unit, values}' }),
  def('flush_system', 'Hệ thống xả', 'text', { display_order: 30 }),
  def('flush_volume', 'Lượng nước xả', 'range', { unit: 'L', display_order: 31 }),
  def('water_pressure', 'Áp lực nước', 'range', { unit: 'MPa', display_order: 32 }),
  def('flow_rate_l_min', 'Lưu lượng nước', 'number', { unit: 'L/min', display_order: 33 }),
  def('power_supply', 'Nguồn điện', 'text', { display_order: 34 }),
  def('weight_kg', 'Trọng lượng', 'number', { unit: 'kg', display_order: 40 }),
  def('capacity_l', 'Dung tích', 'number', { unit: 'L', display_order: 41 }),
  def('diameter_mm', 'Đường kính', 'number', { unit: 'mm', display_order: 42 }),
  def('material', 'Chất liệu', 'text', { filterable: true, display_order: 50 }),
  def('color_finish', 'Màu sắc / hoàn thiện', 'text', { display_order: 51 }),
])

const ALL_GROUPS = ['T01', 'T02', 'T03', 'T04', 'T05', 'T06', 'T07', 'T08', 'T09', 'T10']
// essential = the few facts without which a customer could choose a materially wrong or uninstallable item (M1 contract, now as DATA); display = shown on the Card / PDP.
export const APPLICABILITY = Object.freeze([
  ['T01', 'install_form', 'essential'], ['T01', 'rough_in_mm', 'essential'], ['T01', 'flush_system', 'display'], ['T01', 'flush_volume', 'display'], ['T01', 'water_pressure', 'display'], ['T01', 'power_supply', 'display'], ['T01', 'weight_kg', 'display'],
  ['T02', 'seat_kind', 'essential'], ['T02', 'power_supply', 'display'],
  ['T03.01', 'mounting', 'essential'], ['T03.01', 'dimensions', 'essential'],
  ['T04.01', 'water_type', 'essential'], ['T04.02', 'shower_function', 'essential'], ['T04.03', 'shower_function', 'essential'], ['T04.04', 'shower_function', 'essential'],
  ['T04', 'water_pressure', 'display'], ['T04', 'flow_rate_l_min', 'display'], ['T04', 'diameter_mm', 'display'],
  ['T05', 'dimensions', 'essential'], ['T05', 'capacity_l', 'display'], ['T05', 'weight_kg', 'display'],
  ['T09', 'power_supply', 'display'],
  ...ALL_GROUPS.map((g) => [g, 'material', 'display']),
  ...ALL_GROUPS.map((g) => [g, 'dimensions', g === 'T05' ? 'essential' : 'display']),
  ...ALL_GROUPS.map((g) => [g, 'color_finish', 'display']),
])
export const dictionaryRows = () => DICTIONARY.map((d) => ({ key: { key: d.key }, payload: { label_vi: d.label_vi, scope: d.scope, value_type: d.value_type, unit: d.unit, enum_values: d.enum_values ?? null, filterable: d.filterable, display_order: d.display_order, note: d.note } }))
export const applicabilityRows = () => {
  const seen = new Map()
  for (const [type48, attribute_key, requirement] of APPLICABILITY) seen.set(`${type48}|${attribute_key}`, { key: { type48, attribute_key }, payload: { requirement } }) // later rows override
  return [...seen.values()]
}

// ---------------------------------------------------------------- text helpers
const clean = (t) => String(t ?? '').replace(/[ ​]/g, ' ').replace(/\s+/g, ' ').trim()
const num = (s) => Number(String(s).replace(',', '.'))
const EMPTY = /^(-|–|—|n\/?a|đang cập nhật|updating|không có|không)$/i
const isEmpty = (t) => !t || EMPTY.test(t)
const round = (n) => Math.round(n * 1e6) / 1e6
const shortText = (t, max = 120) => { const v = clean(t); return isEmpty(v) || v.length > max || /[\n\r•]/.test(String(t)) || /^[-*]\s/.test(v) ? null : v }

// ---------------------------------------------------------------- value parsers (each returns null when the text is not unambiguous)
// A stated RANGE ("250-300mm", "120 ~ 155 mm") is not one figure: a single-valued attribute never takes either end, it is recorded as stated-but-not-modelled.
export const RANGE_TEXT = /\d\s*(?:-|–|—|~|đến)\s*\d/
export function parseMm(text) {
  if (RANGE_TEXT.test(clean(text))) return null
  const m = clean(text).match(/(?:^|[^\d.,])(\d+(?:[.,]\d+)?)\s*(?:\(\s*)?(mm|cm)\b/i)
  if (!m) return null
  const v = num(m[1]) * (m[2].toLowerCase() === 'cm' ? 10 : 1)
  return Number.isFinite(v) && v > 0 ? round(v) : null
}

const AXES_VI = { 'dài': 'length', 'd': 'length', 'rộng': 'width', 'r': 'width', 'cao': 'height', 'c': 'height', 'sâu': 'depth', 's': 'depth' }
const AXES_EN = { l: 'length', w: 'width', h: 'height', d: 'depth' }
export function parseDimensions(text, hint = '') {
  const t = clean(text)
  const hasMm = /(?<![A-Za-z])mm(?![A-Za-z])/i.test(t), hasCm = /(?<![A-Za-z])cm(?![A-Za-z])/i.test(t)
  if (isEmpty(t) || (!hasMm && !hasCm)) return null
  const factor = hasCm && !hasMm ? 10 : 1
  const out = { unit: 'mm' }
  // axis WORDS in English before each number: Depth 475mm, Height 270mm, Width 566mm. A zero axis (Height 0mm) is a source that does not state the axis: no value.
  const worded = [...t.matchAll(/\b(depth|height|width|length)\s*[:=]?\s*(\d+(?:[.,]\d+)?)\s*(?:mm|cm)\b/gi)]
  if (worded.length >= 2) {
    for (const m of worded) {
      const axis = m[1].toLowerCase(), v = round(num(m[2]) * factor)
      if (!(v > 0) || (out[axis] !== undefined && out[axis] !== v)) return null
      out[axis] = v
    }
    return out
  }
  // axis letters attached to the numbers: L709 x W380 x H645 / 750D x 1700W x 558H
  const tagged = [...t.matchAll(/(?:\b([LWHD])\s*(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)\s*([LWHD])\b)/g)].map((m) => [AXES_EN[(m[1] ?? m[4]).toLowerCase()], num(m[2] ?? m[3])])
  if (tagged.length >= 2) {
    for (const [axis, v] of tagged) { if (out[axis] !== undefined && out[axis] !== round(v * factor)) return null; out[axis] = round(v * factor) }
    return out
  }
  // plain numbers a x b (x c), optionally with the axis words in the text or in the label: (Dài x Rộng x Cao) / (D x R x C)
  const nums = [...t.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:mm|cm)?\s*(?:[x×]|$|\()/gi)].map((m) => round(num(m[1]) * factor))
  const all = (t.match(/\d+(?:[.,]\d+)?/g) ?? []).map(num)
  if (!/[x×]/i.test(t) || nums.length < 2 || nums.length > 3 || all.length < 2) return null
  const words = (`${t} ${hint}`.match(/\(([^)]*[xX×][^)]*)\)/g) ?? []).map((g) => g.replace(/[()]/g, '').split(/\s*[xX×]\s*/).map((w) => AXES_VI[clean(w).toLowerCase()]))
  const axes = words.find((w) => w.length === nums.length && w.every(Boolean) && new Set(w).size === w.length)
  if (axes) axes.forEach((a, i) => { out[a] = nums[i] })
  else out.values = nums
  return out
}

export function parseRange(text, unitFrom = /\b(mpa|kpa|bar)\b/i) {
  const t = clean(text)
  if (isEmpty(t)) return null
  const conv = { mpa: 1, kpa: 0.001, bar: 0.1 }
  const m = t.match(/(\d+(?:[.,]\d+)?)\s*(mpa|kpa|bar)?\s*(?:~|–|—|-|đến|to)\s*(\d+(?:[.,]\d+)?)\s*(mpa|kpa|bar)/i)
  if (m) {
    const u = (m[4] ?? m[2]).toLowerCase(); const a = num(m[1]) * conv[(m[2] ?? m[4]).toLowerCase()], b = num(m[3]) * conv[u]
    return Number.isFinite(a) && Number.isFinite(b) ? { min: round(Math.min(a, b)), max: round(Math.max(a, b)), unit: 'MPa' } : null
  }
  const s = t.match(/(\d+(?:[.,]\d+)?)\s*(mpa|kpa|bar)\b/i)
  if (s && unitFrom.test(t)) { const v = round(num(s[1]) * conv[s[2].toLowerCase()]); return { min: v, max: v, unit: 'MPa' } }
  return null
}

/** Litres per flush: every number carrying an explicit L / lít, plus the `a/bL` shorthand. Order-free range, so no meaning is inferred from the order. */
export function parseLitres(text) {
  const t = clean(text)
  if (isEmpty(t)) return null
  const found = []
  for (const m of t.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:\(\s*)?(?:l|lít)(?![\p{L}\d])(?!\s*\/\s*(?:phút|min|m(?![\p{L}\d])))/giu)) found.push(num(m[1]))
  const sl = t.match(/(\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)\s*(?:\(\s*)?(?:l|lít)(?![\p{L}\d])/iu)
  if (sl && !found.includes(num(sl[1]))) found.unshift(num(sl[1]))
  const vals = [...new Set(found)].filter((v) => Number.isFinite(v) && v > 0 && v <= 30)
  return vals.length && vals.length <= 3 ? { min: Math.min(...vals), max: Math.max(...vals), unit: 'L' } : null
}

const parseKg = (t) => { const m = clean(t).match(/(\d+(?:[.,]\d+)?)\s*kg\b/i); return m ? num(m[1]) : null }
const parseCapacityL = (t) => { const m = clean(t).match(/(\d+(?:[.,]\d+)?)\s*(?:l|lít)(?![\p{L}\d])(?!\s*\/)/iu); return m ? num(m[1]) : null }
const parseDiameter = (t) => {
  const x = clean(t)
  const sign = x.match(/[ØΦø]\s*(\d+(?:[.,]\d+)?)/)
  if (sign && (/(?<![A-Za-z])mm(?![A-Za-z])/i.test(x) || /(?<![A-Za-z])cm(?![A-Za-z])/i.test(x))) return round(num(sign[1]) * (/(?<![A-Za-z])cm(?![A-Za-z])/i.test(x) && !/(?<![A-Za-z])mm(?![A-Za-z])/i.test(x) ? 10 : 1))
  return parseMm(x)
}
const parseFlow = (t) => { const m = clean(t).match(/(\d+(?:[.,]\d+)?)\s*l\s*\/\s*(?:phút|min|m)(?![\p{L}\d])/iu); return m ? num(m[1]) : null }
const canonicalFlush = (t) => { const v = shortText(t, 80); if (!v) return null; if (/tor+nado/i.test(v)) return /hybrid/i.test(v) ? 'Tornado Hybrid' : 'Tornado'; if (/^siphon$/i.test(v)) return 'Siphon'; if (/^washdown$/i.test(v)) return 'Washdown'; return v }
const colorText = (t) => shortText(String(t).replace(/^\s*#?[A-Za-z0-9]{1,4}\s*:\s*/, ''), 60)

// ---------------------------------------------------------------- spec label -> attribute (compound INAX labels like "Chất liệu & Bề mặt" are prose and are NOT mapped)
const LABELS = [
  [/^tâm xả$/i, 'rough_in_mm'],
  [/^(lượng nước xả|lượng xả|lượng nước sử dụng)$/i, 'flush_volume'],
  [/^hệ thống xả$/i, 'flush_system'],
  [/^áp (lực|suất) nước$/i, 'water_pressure'],
  [/^nguồn điện$/i, 'power_supply'],
  [/^kích thước(?:\s+(?:bồn cầu|bàn cầu|chậu|bồn tắm|sản phẩm))?(?:\s*\([^)]*\))?$/i, 'dimensions'],
  [/^trọng lượng$/i, 'weight_kg'],
  [/^dung tích$/i, 'capacity_l'],
  [/^đường kính$/i, 'diameter_mm'],
  [/^(chất liệu|vật liệu)$/i, 'material'],
  [/^(màu sắc|màu)$/i, 'color_finish'],
  [/^lưu lượng nước$/i, 'flow_rate_l_min'],
]
export const attributeOfLabel = (label) => LABELS.find(([re]) => re.test(clean(label)))?.[1] ?? null

const SINGLE_NUMBER = new Set(['rough_in_mm', 'diameter_mm', 'weight_kg', 'capacity_l', 'flow_rate_l_min'])

/** One parsed fact from a (label, value) pair: { key, value_text?, value_num?, value_unit?, value_json?, raw_text } or null. */
export function factFromSpec(label, value) {
  const key = attributeOfLabel(label)
  const original = String(value ?? '')
  const raw = clean(value)
  if (!key || isEmpty(raw)) return null
  const base = { key, raw_text: raw }
  if (SINGLE_NUMBER.has(key) && RANGE_TEXT.test(raw)) return { ...base, state: 'unknown', reason: 'range_not_modelled' }
  switch (key) {
    case 'rough_in_mm': { const v = parseMm(raw); return v ? { ...base, value_num: v, value_unit: 'mm' } : null }
    case 'diameter_mm': { const v = parseDiameter(raw); return v ? { ...base, value_num: v, value_unit: 'mm' } : null }
    case 'weight_kg': { const v = parseKg(raw); return v ? { ...base, value_num: v, value_unit: 'kg' } : null }
    case 'capacity_l': { const v = parseCapacityL(raw); return v ? { ...base, value_num: v, value_unit: 'L' } : null }
    case 'flow_rate_l_min': { const v = parseFlow(raw); return v ? { ...base, value_num: v, value_unit: 'L/min' } : null }
    case 'dimensions': { const v = parseDimensions(raw, label); return v ? { ...base, value_json: v, value_unit: 'mm' } : null }
    case 'flush_volume': { const v = parseLitres(raw); return v ? { ...base, value_json: v, value_unit: 'L' } : null }
    case 'water_pressure': { const v = parseRange(raw); return v ? { ...base, value_json: v, value_unit: 'MPa' } : null }
    case 'flush_system': { const v = canonicalFlush(original); return v ? { ...base, value_text: v } : null }
    case 'power_supply': { const v = shortText(original, 120); return v ? { ...base, value_text: v } : null }
    case 'material': { const v = shortText(original, 120); return v ? { ...base, value_text: v } : null }
    case 'color_finish': { const v = colorText(original); return v ? { ...base, value_text: v } : null }
    default: return null
  }
}

// ---------------------------------------------------------------- title facts (the M1 detection, now producing the enum value; several different matches = a conflict)
// Rules are listed in order of precedence. mode 'first' = the first matching class decides (a functional class beats a weaker one: an electronic seat is the
// class even if it also closes softly); mode 'conflict' = two different matches are an explicit conflict. install_form: structural forms conflict among
// themselves, "thông minh" (a feature) only applies when no structural form is stated.
const TITLE_RULES = {
  install_form: { mode: 'conflict', rules: [['mot_khoi', /1 khối|một khối|liền khối/i], ['hai_khoi', /2 khối|hai khối/i], ['treo_tuong', /treo tường/i], ['dat_san', /đặt sàn/i]], fallback: [['thong_minh', /neorest|thông minh/i]] },
  seat_kind: { mode: 'first', rules: [['dien_tu', /điện tử|washlet|eco ?washer/i], ['rua_co', /rửa cơ/i], ['dong_em', /đóng êm/i], ['dong_thuong', /đóng thường|nắp thường/i]] },
  mounting: { mode: 'conflict', rules: [['dat_ban', /đặt (?:trên )?bàn|để bàn/i], ['am_ban', /(?<!bán )âm bàn/i], ['ban_am', /bán âm/i], ['duong_vanh', /dương vành/i], ['duong_ban', /dương bàn/i], ['treo_tuong', /treo tường/i], ['chan_lung', /chân lửng/i], ['dat_san', /đặt sàn/i], ['goc', /\bgóc\b/i]] },
  water_type: { mode: 'first', rules: [['cam_ung', /cảm ứng/i], ['nhiet_do', /nhiệt độ|ổn nhiệt/i], ['nong_lanh', /nóng lạnh/i], ['lanh', /(?<!nóng )\blạnh\b/i]] },
}
export const SPOUT_ONLY_TITLE = /^Vòi xả bồn(?: tắm)?(?: [A-Z]{1,3})?$/
const SHOWER_TERMS = [['nóng lạnh', /nóng lạnh/i], ['nhiệt độ', /nhiệt độ|ổn nhiệt|nhiệt/i], ['lạnh', /(?<!nóng )\blạnh\b/i], ['âm tường', /âm tường/i], ['gắn tường', /gắn tường/i], ['cây', /\bsen cây\b|\bcây sen\b/i], ['đặt sàn', /đặt sàn/i]]

function enumFact(key, words) {
  const { mode, rules, fallback } = TITLE_RULES[key]
  let hit = rules.filter(([, re]) => re.test(words)).map(([v]) => v)
  if (!hit.length && fallback) hit = fallback.filter(([, re]) => re.test(words)).map(([v]) => v)
  if (!hit.length) return null
  if (mode === 'first' || hit.length === 1) return { key, value_text: hit[0] }
  return { key, state: 'conflict', value_text: hit.join('; ') }
}

/**
 * All facts of one SKU, from its official page data. `rec` = { type48, title, display_name, specs: [[label, value]], dimensions, evidenceBase }.
 * Returns rows ready for an attribute_value patch (key + payload), source official_page. Only attributes applicable to the SKU's group are produced.
 */
export function extractSkuFacts({ brand, mfr_code, type48, title = '', display_name = '', specs = [], dimensions = null, evidence = {}, source = 'official_page' }) {
  const group = groupOf(type48)
  const applicable = new Set(APPLICABILITY.filter(([t]) => t === type48 || t === group).map(([, k]) => k))
  const words = clean([title, display_name].join(' '))
  const specLines = (Array.isArray(specs) ? specs : []).filter((kv) => Array.isArray(kv) && kv.length === 2).map(([l, v]) => [clean(l), clean(v)])
  const specText = specLines.map(([l, v]) => `${l}: ${v}`).join(' \n ')
  const found = new Map() // key -> [{ fact, label }]
  const add = (fact, label) => { if (fact && applicable.has(fact.key)) found.set(fact.key, [...(found.get(fact.key) ?? []), { fact, label }]) }
  for (const [label, value] of specLines) add(factFromSpec(label, value), label)
  if (dimensions) add(factFromSpec('Kích thước', dimensions), 'sku.dimensions')
  for (const key of ['install_form', 'seat_kind', 'mounting', 'water_type']) add(enumFact(key, `${words} ${specText}`), 'title/specs')
  if (applicable.has('shower_function')) {
    const terms = SHOWER_TERMS.filter(([, re]) => re.test(`${words} ${specText}`)).map(([t]) => t)
    if (terms.length) add({ key: 'shower_function', value_text: terms.join('; ') }, 'title/specs')
  }
  // a wall-hung toilet has no floor rough-in: an explicit, evidenced "not applicable" (the M1 rule) instead of a missing value
  const installForm = found.get('install_form')?.[0]?.fact
  const rows = []
  for (const [key, entries] of found) {
    const distinct = new Map(entries.map(({ fact, label }) => [JSON.stringify([fact.state ?? 'known', fact.value_text ?? null, fact.value_num ?? null, fact.value_json ?? null]), { fact, label }]))
    const items = [...distinct.values()]
    const labels = [...new Set(entries.map((e) => e.label))]
    const ev = { ...evidence, labels }
    if (items.length === 1) {
      const { key: _key, reason, ...payload } = items[0].fact
      rows.push({ key: { brand, mfr_code, attribute_key: key, source }, payload: { state: 'known', ...payload, evidence: reason ? { ...ev, reason } : ev } })
    } else {
      rows.push({ key: { brand, mfr_code, attribute_key: key, source }, payload: { state: 'conflict', value_text: items.map((i) => i.fact.value_text ?? i.fact.raw_text ?? JSON.stringify(i.fact.value_json ?? i.fact.value_num)).join(' | '), raw_text: items.map((i) => i.fact.raw_text ?? i.fact.value_text ?? '').filter(Boolean).join(' | ') || null, evidence: { ...ev, candidates: items.length } } })
    }
  }
  if (applicable.has('rough_in_mm') && !found.has('rough_in_mm') && installForm?.value_text === 'treo_tuong') {
    rows.push({ key: { brand, mfr_code, attribute_key: 'rough_in_mm', source }, payload: { state: 'unknown', evidence: { ...evidence, not_applicable: true, reason: 'wall_hung_has_no_floor_rough_in', basis: 'install_form=treo_tuong' } } })
  }
  // D02 (Owner decision): a bath SPOUT (T04.04) whose manufacturer title names no shower ("Vòi xả bồn", "Vòi xả bồn GB") has no shower outlet: an evidenced "not applicable". The title
  // must be exactly the spout form; every combination with a shower, hand shower or column ("kèm sen tắm", "sen cây") keeps its real requirement.
  const officialTitle = clean(title)
  if (applicable.has('shower_function') && type48 === 'T04.04' && !found.has('shower_function') && SPOUT_ONLY_TITLE.test(officialTitle)) {
    rows.push({ key: { brand, mfr_code, attribute_key: 'shower_function', source }, payload: { state: 'unknown', evidence: { ...evidence, not_applicable: true, reason: 'spout_only_has_no_shower_outlet', basis: 'official_title', title: officialTitle } } })
  }
  return rows
}
