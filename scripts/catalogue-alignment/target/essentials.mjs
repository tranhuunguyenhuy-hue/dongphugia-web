// Project CA (#618): minimum viable product data (MVPD) — the few type-specific facts without which a customer could
// choose a materially wrong or uninstallable item. Everything else (descriptions, extra images, manuals, series,
// related items) is optional enrichment. Facts are only DETECTED in the manufacturer's own wording; never invented.
import { groupOf } from '../taxonomy-48.mjs'

const has = (re) => (t) => re.test(t)
const FACTS = {
  install_form: has(/1 khối|một khối|2 khối|hai khối|liền khối|treo tường|đặt sàn|thông minh|neorest/i),
  rough_in: has(/tâm xả|tâm thoát|rough/i),
  seat_kind: has(/đóng êm|rửa cơ|điện tử|washlet|eco ?washer|đóng thường|nắp thường/i),
  mounting: has(/đặt bàn|âm bàn|bán âm|treo tường|dương vành|dương bàn|chân lửng|đặt sàn|góc/i),
  water_type: has(/nóng lạnh|nước lạnh|\blạnh\b|cảm ứng|nhiệt độ|ổn nhiệt/i),
  shower_function: has(/nóng lạnh|nhiệt|lạnh|âm tường|gắn tường|cây|đặt sàn/i),
}

/** Required facts per 48-type (by group, with type overrides). Parts (T10) are reviewed separately (CA-D12). */
export function requiredFacts(type48) {
  const g = groupOf(type48)
  if (g === 'T01') return ['install_form', 'rough_in']
  if (g === 'T02') return ['seat_kind']
  if (type48 === 'T03.01') return ['mounting', 'dimensions']
  if (type48 === 'T04.01') return ['water_type']
  if (['T04.02', 'T04.03', 'T04.04'].includes(type48)) return ['shower_function']
  if (g === 'T05') return ['dimensions']
  return []
}

export function dimensionsOf(rec) {
  if (rec.size) return rec.size
  const lines = [...(rec.specs ?? []), ...(rec.dimensions ?? [])].map(([k, v]) => `${k}: ${v}`)
  const hit = lines.find((l) => /kích thước|kích cỡ|dimension/i.test(l) && /\d/.test(l)) ?? lines.find((l) => /\d{2,4}\s*(mm)?\s*[x×]\s*\d{2,4}/i.test(l))
  if (hit) return hit
  const d = (rec.dimensions ?? []).filter(([, v]) => /\d/.test(v))
  return d.length >= 2 ? d.map(([k, v]) => `${k} ${v}`).join(', ') : null
}

/** -> list of missing required fact names for this record and type. */
export function missingFacts(rec, type48) {
  const words = [rec.name, rec.type_label, rec.page_title_code, ...(rec.specs ?? []).flat()].filter(Boolean).join(' \n ')
  const missing = []
  for (const f of requiredFacts(type48)) {
    if (f === 'dimensions') { if (!dimensionsOf(rec)) missing.push(f); continue }
    // a wall-hung toilet has no floor rough-in
    if (f === 'rough_in' && /treo tường/i.test(words)) continue
    if (!FACTS[f](words)) missing.push(f)
  }
  return missing
}

/** Which of `facts` a secondary text (e.g. the DPG legacy spec JSON of an exactly matched row) states. */
export function factsStatedIn(text, facts) {
  const t = String(text ?? '')
  return facts.filter((f) => (f === 'dimensions' ? /\d{2,4}\s*(mm)?\s*[x×]\s*\d{2,4}/i.test(t) || /kích thước/i.test(t) : f === 'rough_in' ? /tâm xả"?\s*:\s*"?\s*\d/i.test(t) : FACTS[f](t)))
}
