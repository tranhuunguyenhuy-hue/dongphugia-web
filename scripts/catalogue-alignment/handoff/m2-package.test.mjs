import { describe, expect, it } from 'vitest'
import { BANNED_CLAIMS, editorialRow, galleryRow, heroRows, judgeFact, numbersIn, provenanceOf } from './m2-package.mjs'

const LONG = 'Bàn cầu một khối TOTO MS885DW25 có kích thước công bố 722 × 386 × 546 mm. Đối chiếu tâm xả 305 mm với đầu chờ thực tế trước khi lắp để chọn đúng cấu hình cho phòng tắm.'
const edit = (o = {}) => ({ display_name: 'Bàn cầu 1 khối TOTO MS885DW25', short_description: 'Bàn cầu một khối TOTO MS885DW25, kích thước công bố 722 × 386 × 546 mm.', long_description: LONG,
  seo_title: 'Bàn cầu 1 khối TOTO MS885DW25', seo_description: 'Bàn cầu 1 khối TOTO MS885DW25, kích thước 722 × 386 × 546 mm, tâm xả 305 mm theo tài liệu hãng.', features: [{ text: 'Tâm xả 305 mm' }], selection_guidance: null, review: 'codex_individual_edit', ...o })
const ctx = (o = {}) => ({ productKey: 'MS885DW25', quotes: ['L722 x W386 x H546 (mm)', '305 (mm)'], duplicates: 1, evidenceNote: { codex_batch: 'm2-01' }, ...o })

describe('M2.6 package rules: content', () => {
  it('normalises numbers (thousands separators, decimal comma) and ignores wording counts', () => {
    expect([...numbersIn('1.700 × 900 mm, 4,5 lít, 0.05 MPa, 1 khối, 2 chế độ')].sort()).toEqual(['0.05', '1700', '4.5', '900'])
  })
  it('approves copy that passes every constraint and is grounded in the evidence; the digits of the exact code are not claims', () => {
    const r = editorialRow(edit(), ctx())
    expect(r).toMatchObject({ approved: true, failures: [], payload: { status: 'approved', authored_by: 'codex' } })
    const withCode = edit({ display_name: 'Vách ngăn tiểu nam TOTO AW115J', short_description: 'Vách ngăn tiểu nam TOTO AW115J, kích thước công bố 100 × 350 mm.', long_description: 'Vách ngăn tiểu nam TOTO AW115J, mã AW115J. Kích thước công bố 100 × 350 × 760 mm; đối chiếu vị trí lắp với bản vẽ đúng mã trước khi thi công.', seo_title: 'Vách ngăn tiểu nam TOTO AW115J', seo_description: 'Vách ngăn tiểu nam TOTO AW115J, kích thước 100 × 350 × 760 mm theo tài liệu của hãng, đối chiếu bản vẽ.', features: [{ text: 'Kích thước 100 × 350 × 760 mm' }] })
    expect(editorialRow(withCode, ctx({ productKey: 'AW115J', quotes: ['L350 x W100 x760H mm'] })).failures).toEqual([]) // 115 is the code, not a claim
  })
  it('keeps unfit copy as a DRAFT with the failing field dropped and the reason named: too short, duplicate, source-limited, banned claim, unsupported number, missing code', () => {
    const f = (o, c) => editorialRow(edit(o), ctx(c)).failures
    expect(f({ long_description: 'Quá ngắn.' })).toContain('long_description_too_short')
    expect(f({}, { duplicates: 3 })).toContain('generic_duplicate_long_description')
    expect(f({ review: 'source_limited_editorial' })).toContain('source_limited')
    expect(f({ long_description: `${LONG} Sản phẩm tốt nhất thị trường.` })).toContain('unsupported_or_generic_claim')
    expect(f({ long_description: `${LONG} Dung tích 999 L.` })).toContain('number_not_in_evidence')
    expect(f({ display_name: 'Bàn cầu 1 khối TOTO' })).toContain('title_missing_exact_code')
    expect(f({ seo_description: 'Quá ngắn' })).toContain('seo_description_length')
    const short = editorialRow(edit({ long_description: 'Quá ngắn.' }), ctx())
    expect(short.payload).toMatchObject({ status: 'draft', long_description: null })
    expect(short.payload.evidence.qa_failures).toContain('long_description_too_short')
    expect(BANNED_CLAIMS).toContain('giảm giá')
  })
})

describe('M2.6 package rules: media', () => {
  const l = (o = {}) => ({ option_key: 'TOTO|VN|X', native_grade: 'B', status: 'proposed', alpha_bounds_px: [48, 120, 912, 1080], sha256: 'a'.repeat(64), master_sha256: 'b'.repeat(64), ...o })
  const pixels = (o = {}) => ({ width: 960, height: 1200, alpha: true, corners_transparent: true, bounds: [48, 120, 912, 1080], inset_ok: true, sha256: 'a'.repeat(64), ...o })
  const base = { master: { sha256: 'b'.repeat(64), width: 1500, height: 1500, bytes: 5, url: 'archive://r@c/m.png', storage_ref: 'archive:r@c:m.png' }, derivativeRef: { url: 'archive://r@c/d.webp', storage_ref: 'archive:r@c:d.webp' }, derivativeBytes: 9, provenance: { source: 'dpg_cdn', rights: 'dpg_existing' } }
  it('a verified A/B/C derivative is a selected hero with its master; grade D and a finish-identity hold are candidates WITHOUT a grade', () => {
    const ok = heroRows(l(), { ...base, pixels: pixels() })
    expect(ok.failures).toEqual([])
    expect(ok.rows.map((r) => [r.role, r.payload.kind, r.payload.hero_grade, r.payload.status])).toEqual([['master', 'hero_master', 'B', 'selected'], ['derivative', 'listing_derivative', 'B', 'selected']])
    expect(ok.rows[1].payload).toMatchObject({ aspect: '4:5', width: 960, height: 1200, derivative_of_url: 'archive://r@c/m.png', verified: true })
    const d = heroRows(l({ native_grade: 'D', status: 'proposed_temporary_grade_d' }), { ...base, pixels: pixels() })
    expect(d.rows.map((r) => [r.payload.hero_grade, r.payload.status, r.payload.selection_reason])).toEqual([[null, 'candidate', 'temporary_grade_d'], [null, 'candidate', 'temporary_grade_d']])
    expect(heroRows(l({ status: 'hold_finish_identity' }), { ...base, pixels: pixels() }).rows[0].payload).toMatchObject({ hero_grade: null, selection_reason: 'hold_finish_identity' })
  })
  it('writes NOTHING for a row that fails the importer\'s own pixel checks, rights or hash checks, and names every reason', () => {
    const r = heroRows(l(), { ...base, provenance: null, pixels: pixels({ width: 480, alpha: false, corners_transparent: false, inset_ok: false, bounds: [0, 0, 1, 1], sha256: 'c'.repeat(64) }) })
    expect(r.rows).toEqual([])
    expect(r.failures).toEqual(expect.arrayContaining(['master_pixel_source_rights_unknown', 'derivative_not_960x1200', 'derivative_not_transparent', 'derivative_corners_not_transparent', 'alpha_bounds_differ_from_the_record', 'subject_outside_the_5_percent_inset', 'derivative_hash_differs']))
    expect(heroRows(l(), { ...base, master: { ...base.master, sha256: 'd'.repeat(64) }, pixels: pixels() }).failures).toContain('master_hash_differs')
  })
  it('maps the pixel source host to the existing source and rights values only', () => {
    expect(provenanceOf('https://dpg-products.b-cdn.net/migrated/toto/a.jpg')).toEqual({ source: 'dpg_cdn', rights: 'dpg_existing' })
    expect(provenanceOf('https://vn.toto.com/ms885dw25/x.png')).toEqual({ source: 'manufacturer_site', rights: 'manufacturer_authorized' })
    expect(provenanceOf('https://example.com/a.jpg')).toBeNull()
    expect(provenanceOf('not a url')).toBeNull()
  })
  it('a gallery photo is a detail image and a technical drawing is its own kind; neither carries a hero grade', () => {
    const g = { source: 'dpg_cdn', source_url: 'https://dpg-products.b-cdn.net/x.png', sha256: 'e'.repeat(64) }
    expect(galleryRow({ ...g, role: 'product_detail' }, { storageRef: 'archive:r@c:x.png', bytes: 1, width: 1200, height: 1200 })).toMatchObject({ kind: 'detail', role: 'photo', status: 'selected', verified: true, source: 'dpg_cdn', rights: 'dpg_existing' })
    const t = galleryRow({ ...g, role: 'technical_drawing' }, { storageRef: 'archive:r@c:x.png', bytes: 1, width: 1200, height: 1200 })
    expect(t).toMatchObject({ kind: 'technical_drawing', role: 'technical' })
    expect(t.hero_grade).toBeUndefined()
  })
})

describe('M2.6 package rules: facts are re-judged by the importer\'s own parsers', () => {
  const sku = { brand: 'TOTO', mfr_code: 'MS885DW25#XW', type48: 'T01.01' }
  const ev = [{ field_label: 'Tâm xả', quote: '305 mm' }]
  const fact = (o = {}) => ({ field: 'rough_in', type: 'number', unit: 'mm', value: 305, status: 'proposed', ...o })
  it('a value the importer reproduces from the quote and does not hold yet is new and verified; an equal stored value agrees; a different one is kept as a difference', () => {
    expect(judgeFact(fact(), ev, sku, null)).toMatchObject({ verdict: 'new_verified', attribute_key: 'rough_in_mm', payload: { value_num: 305 } })
    expect(judgeFact(fact(), ev, sku, { state: 'known', value_num: '305', value_text: null, value_json: null }).verdict).toBe('agrees_with_stored')
    expect(judgeFact(fact(), ev, sku, { state: 'known', value_num: 250, value_text: null, value_json: null }).verdict).toBe('differs_from_stored')
  })
  it('never writes what the importer cannot confirm: a wrong value, an unmapped field, ordered numbers (display only) and any status other than proposed', () => {
    expect(judgeFact(fact({ value: 220 }), ev, sku, null).verdict).toBe('importer_value_differs')
    expect(judgeFact(fact({ field: 'shape' }), ev, sku, null).verdict).toBe('not_in_dictionary')
    expect(judgeFact(fact({ field: 'dimensions', type: 'ordered_numbers', value: [1, 2, 3] }), ev, sku, null).verdict).toBe('ordered_numbers_display_only')
    for (const status of ['unknown', 'conflict', 'hold_identity_or_type', 'review_against_e01']) expect(judgeFact(fact({ status }), ev, sku, null).verdict).toBe(`status_${status}`)
    expect(judgeFact(fact(), [{ field_label: 'Ghi chú', quote: 'không có số' }], sku, null).verdict).toBe('unverified_by_importer_parser')
  })
  it('manufacturer wording trimmed or reordered by Codex agrees; an enum difference never does', () => {
    const material = (value) => judgeFact({ field: 'material', type: 'text', value, status: 'proposed' }, [{ field_label: 'Chất liệu', quote: 'Đồng mạ Niken - Crom' }], { ...sku, type48: 'T04.01' }, null)
    expect(material('Đồng mạ crôm/niken').verdict).toBe('agrees_wording_trimmed')
    expect(material('Nhựa').verdict).toBe('importer_value_differs')
  })
})
