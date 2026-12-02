// Project CA (#618) M2.6: the PURE rules that turn Codex's private producer files (ca-m2/1 envelope, pinned archive commits) into dpg-ca-patches/1 patch rows. No file or database is touched
// here (the CLI build-m2-package.mjs reads the pinned commits and the exact-key universe); every rule is deterministic and testable. "Integrity PASS is not factual QA PASS": each row is
// re-judged by the importer's own rules (its own parsers on the evidence quote, the table constraints, the exact keys, a numeric-claim check, a generic-duplicate check, the pixels of an
// image) and a row that fails is NOT written: it becomes a ledger entry with its reason, never a silent drop and never an approved record.
import { extractSkuFacts } from '../../../supabase/functions/_shared/catalogue/attributes.mjs'

export const PACKAGE_SOURCE = 'ca-m2/1'
export const QA = Object.freeze({ title: [8, 160], short: [20, 400], long: [80, 4000], seoTitle: [10, 70], seoDescription: [50, 170], highlights: [1, 8], guide: 1500 })
// Marketing claims the importer never approves (superlatives, unsupported guarantees, promotions, price words): a hit makes the copy a draft.
export const BANNED_CLAIMS = Object.freeze(['tốt nhất', 'số 1', 'số một', 'hàng đầu', 'cao cấp nhất', 'rẻ nhất', 'giá rẻ', 'giảm giá', 'khuyến mãi', 'ưu đãi', 'miễn phí', 'cam kết', 'đảm bảo 100%', '100%', 'chính hãng 100'])

const inRange = (s, [lo, hi]) => typeof s === 'string' && s.length >= lo && s.length <= hi
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()

/** The numbers a text states, normalised (1.700 -> 1700, 4,5 -> 4.5). Only figures of two digits or more count (a "1 khối" or "2 chế độ" is wording). */
export function numbersIn(text) {
  const out = new Set()
  for (const m of String(text ?? '').matchAll(/\d+(?:[.,]\d+)*/g)) {
    let t = m[0]
    if (/^\d{1,3}(?:\.\d{3})+$/.test(t)) t = t.replaceAll('.', '') // thousands separator
    else t = t.replace(',', '.')
    t = t.replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1')
    if (t.replace('.', '').length >= 2) out.add(t)
  }
  return out
}

/**
 * One editorial proposal -> a content patch row and its QA verdict. `quotes` = the evidence quotes of the Card (strings), `duplicates` = how many Cards share the identical long text,
 * `evidenceNote` = provenance to keep. A field that cannot satisfy the table constraint is dropped (null) and named in `failures`; only a row with NO failure is `approved`.
 */
export function editorialRow(e, { productKey, quotes, duplicates, evidenceNote }) {
  const failures = []
  const title = clean(e.display_name)
  const short = clean(e.short_description)
  const long = clean(e.long_description)
  const seoTitle = clean(e.seo_title)
  const seoDescription = clean(e.seo_description)
  const highlights = (e.features ?? []).map((f) => clean(f.text)).filter(Boolean).slice(0, QA.highlights[1])
  const guide = e.selection_guidance ? clean(e.selection_guidance) : null
  const ok = {
    title: inRange(title, QA.title), short: inRange(short, QA.short), long: inRange(long, QA.long), seoTitle: inRange(seoTitle, QA.seoTitle), seoDescription: inRange(seoDescription, QA.seoDescription),
  }
  if (!ok.title) failures.push('title_length')
  if (!ok.short) failures.push('short_description_length')
  if (!ok.long) failures.push('long_description_too_short')
  if (!ok.seoTitle) failures.push('seo_title_length')
  if (!ok.seoDescription) failures.push('seo_description_length')
  if (highlights.length < QA.highlights[0]) failures.push('no_highlights')
  if (e.review === 'source_limited_editorial') failures.push('source_limited')
  if (ok.long && duplicates > 1) failures.push('generic_duplicate_long_description')
  if (!title.toLowerCase().includes(String(productKey).toLowerCase())) failures.push('title_missing_exact_code')
  const copy = [title, short, long, seoTitle, seoDescription, ...highlights, guide ?? ''].join(' ').toLowerCase()
  if (BANNED_CLAIMS.some((b) => copy.includes(b))) failures.push('unsupported_or_generic_claim')
  const evidenceNumbers = new Set([...quotes.flatMap((q) => [...numbersIn(q)]), ...numbersIn(`${productKey} ${title}`)]) // the digits of the exact code are identifiers, not claims
  const unsupported = [...numbersIn([short, long, ...highlights, seoDescription, guide ?? ''].join(' '))].filter((n) => !evidenceNumbers.has(n))
  if (unsupported.length) failures.push('number_not_in_evidence')
  const payload = {
    title: ok.title ? title : null, short_description: ok.short ? short : null, long_description: ok.long ? long : null,
    highlights: highlights.length ? highlights : null, selection_guide: guide && guide.length <= QA.guide ? guide : null,
    seo_title: ok.seoTitle ? seoTitle : null, seo_description: ok.seoDescription ? seoDescription : null,
    status: failures.length ? 'draft' : 'approved', authored_by: 'codex', evidence: { ...evidenceNote, review: e.review, qa_failures: failures, unsupported_numbers: unsupported.slice(0, 6) },
  }
  return { payload, failures, approved: !failures.length }
}

/** Gallery photo / technical drawing (verified by Codex's visual QA, hash checked by the builder) -> media_meta payload on the DPG source URL; the approved file is the storage reference. */
export function galleryRow(g, { storageRef, bytes, width, height }) {
  const technical = /technical|drawing|ban_ve|bản vẽ/i.test(g.role ?? '')
  return {
    url: g.source_url, source: g.source === 'dpg_cdn' ? 'dpg_cdn' : 'manufacturer_site', rights: g.source === 'dpg_cdn' ? 'dpg_existing' : 'manufacturer_authorized',
    role: technical ? 'technical' : 'photo', status: 'selected', selection_reason: technical ? 'codex_verified_technical_drawing' : 'codex_verified_gallery_photo',
    kind: technical ? 'technical_drawing' : 'detail', sha256: g.sha256, width, height, bytes, has_alpha: false, storage_ref: storageRef, verified: true,
  }
}

/** Host of the pixel source of a hero master -> the existing source / rights pair (nothing else is accepted: an unknown host keeps the asset out). */
export function provenanceOf(url) {
  let host = ''
  try { host = new URL(url).hostname } catch { return null }
  if (host === 'dpg-products.b-cdn.net') return { source: 'dpg_cdn', rights: 'dpg_existing' }
  if (host === 'vn.toto.com' || host === 'www.toto.com' || host.endsWith('.toto.com') || host === 'www.inax.com.vn' || host.endsWith('inax-vn.s3.ap-southeast-1.amazonaws.com') || host === 's3-ap-southeast-1.amazonaws.com') return { source: 'manufacturer_site', rights: 'manufacturer_authorized' }
  return null
}

/**
 * One D06 listing derivative (4:5, 960x1200, transparent) of an exact option, with its verified master. `pixels` = what the builder measured on the decoded file.
 * A/B/C verified -> a selected master and derivative with the grade; temporary grade D or a finish-identity hold -> candidates WITHOUT a grade (they never count as a hero).
 */
export function heroRows(l, { master, derivativeRef, derivativeBytes, pixels, provenance }) {
  const failures = []
  if (!provenance) failures.push('master_pixel_source_rights_unknown')
  if (pixels.width !== 960 || pixels.height !== 1200) failures.push('derivative_not_960x1200')
  if (!pixels.alpha) failures.push('derivative_not_transparent')
  if (!pixels.corners_transparent) failures.push('derivative_corners_not_transparent')
  if (JSON.stringify(pixels.bounds) !== JSON.stringify(l.alpha_bounds_px)) failures.push('alpha_bounds_differ_from_the_record')
  if (!pixels.inset_ok) failures.push('subject_outside_the_5_percent_inset')
  if (pixels.sha256 !== l.sha256) failures.push('derivative_hash_differs')
  if (master.sha256 !== l.master_sha256) failures.push('master_hash_differs')
  const graded = ['A', 'B', 'C'].includes(l.native_grade) && l.status === 'proposed'
  const status = failures.length ? null : graded ? 'selected' : 'candidate'
  const reason = graded ? `d06_native_grade_${l.native_grade}` : l.status === 'hold_finish_identity' ? 'hold_finish_identity' : 'temporary_grade_d'
  if (status === null) return { failures, rows: [] }
  const common = { source: provenance.source, rights: provenance.rights, role: 'photo', status, selection_reason: reason, verified: true }
  const masterRow = { ...common, url: master.url, kind: 'hero_master', hero_grade: graded ? l.native_grade : null, sha256: master.sha256, width: master.width, height: master.height, bytes: master.bytes, has_alpha: true, storage_ref: master.storage_ref }
  const derivativeRow = { ...common, url: derivativeRef.url, kind: 'listing_derivative', hero_grade: graded ? l.native_grade : null, aspect: '4:5', sha256: l.sha256, width: 960, height: 1200, bytes: derivativeBytes, has_alpha: true, storage_ref: derivativeRef.storage_ref, derivative_of_url: master.url }
  return { failures: [], rows: [{ role: 'master', payload: masterRow }, { role: 'derivative', payload: derivativeRow }] }
}

/** Codex option fact -> the importer's attribute, judged by the importer's own parsers on the evidence quote. Returns { verdict, attribute_key?, fact? }. */
export const FIELD_TO_ATTRIBUTE = Object.freeze({
  rough_in: 'rough_in_mm', dimensions: 'dimensions', flush_volume: 'flush_volume', water_pressure: 'water_pressure', flush_system: 'flush_system', body_form: 'install_form', mounting: 'mounting',
  seat_kind: 'seat_kind', water_type: 'water_type', material: 'material', finish: 'color_finish', capacity: 'capacity_l', diameter: 'diameter_mm', flow_rate: 'flow_rate_l_min',
})
const TITLE_LABEL = /^tiêu đề/i
const stable = (v) => (v !== null && typeof v === 'object' ? (Array.isArray(v) ? v.map(stable) : Object.fromEntries(Object.keys(v).sort().map((k) => [k, stable(v[k])]))) : v)
const same = (a, b) => JSON.stringify(stable(a ?? null)) === JSON.stringify(stable(b ?? null))

export function judgeFact(f, evidence, { brand, mfr_code, type48 }, existing) {
  const attribute = FIELD_TO_ATTRIBUTE[f.field]
  if (!attribute) return { verdict: 'not_in_dictionary' }
  if (f.status !== 'proposed') return { verdict: `status_${f.status}` }
  if (f.type === 'ordered_numbers') return { verdict: 'ordered_numbers_display_only' } // no axis meaning: never a semantic dimension or a filter value
  const quotes = evidence.filter(Boolean)
  const titles = quotes.filter((e) => TITLE_LABEL.test(e.field_label)).map((e) => e.quote)
  const specs = quotes.filter((e) => !TITLE_LABEL.test(e.field_label)).map((e) => [e.field_label, e.quote])
  const mine = extractSkuFacts({ brand, mfr_code, type48, title: titles.join(' '), specs }).find((r) => r.key.attribute_key === attribute)
  if (!mine || mine.payload.state !== 'known') return { verdict: 'unverified_by_importer_parser' }
  const compare = ['value_text', 'value_num', 'value_json'].every((k) => same(norm(mine.payload[k]), norm(valueOf(f, k))))
  const contained = typeof f.value === 'string' && typeof mine.payload.value_text === 'string' && !['install_form', 'mounting', 'seat_kind', 'water_type'].includes(attribute) && tokensWithin(f.value, mine.payload.value_text)
  if (!compare && contained) return { verdict: 'agrees_wording_trimmed' } // the manufacturer's own wording is kept; Codex trimmed it
  if (!compare) return { verdict: 'importer_value_differs', mine: mine.payload }
  const stored = existing
  if (stored && stored.state === 'known') return same(norm(stored.value_text), norm(mine.payload.value_text)) && same(stored.value_num === null ? null : Number(stored.value_num), mine.payload.value_num ?? null) && same(stored.value_json ?? null, mine.payload.value_json ?? null)
    ? { verdict: 'agrees_with_stored' } : { verdict: 'differs_from_stored', mine: mine.payload }
  return { verdict: 'new_verified', attribute_key: attribute, payload: mine.payload }
}
/** Every word of `a` appears in `b` (case, diacritics, punctuation and word order ignored): the same wording, trimmed or reordered. */
const tokensWithin = (a, b) => { const t = (x) => String(x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean); const bt = new Set(t(b)); const at = t(a); return at.length > 0 && at.every((w) => bt.has(w)) }
const norm = (v) => (typeof v === 'string' ? v.toLowerCase().replace(/\s+/g, ' ').trim() : v ?? null)
/** Codex's value in the importer's representation of the attribute (the dictionary type), or null where the importer stores it differently. */
function valueOf(f, k) {
  if (k === 'value_num') return typeof f.value === 'number' && !['flush_volume'].includes(f.field) ? f.value : null
  if (k === 'value_text') return typeof f.value === 'string' ? f.value : null
  if (k === 'value_json') {
    if (f.field === 'flush_volume' && typeof f.value === 'number') return { min: f.value, max: f.value, unit: 'L' }
    if (f.type === 'interval' && f.value) return { min: f.value.min, max: f.value.max, unit: f.unit }
    if (f.type === 'dimensions' && f.value) return { unit: 'mm', ...f.value }
  }
  return null
}
