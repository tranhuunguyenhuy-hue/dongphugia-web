// @vitest-environment node
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildBundle } from './build-import-bundle.mjs'
import { lockCluster, unlockCluster } from './cluster-lock.mjs'
import { acceptContentRows, assessContent } from './content-acceptance.mjs'
import { runStages, validateRequest } from './import-lane.mjs'
import { ddlSlices, loadFoundationSchema } from './load-schema.mjs'
import { M2_OPERATIONS, m2ApplyStaged } from './m2-ops.mjs'
import { PATCH_PACKAGE_SCHEMA, m2StageUploads, parseUploadList } from './m2-upload.mjs'

const longOk = (code, extra = '') => `Sản phẩm ${code} do nhà sản xuất công bố, kích thước và thông số được ghi theo trang chính thức. Thiết bị phù hợp lắp đặt trong phòng tắm gia đình, vận hành ổn định và dễ vệ sinh hằng ngày. ${extra}`.trim()
const goodRow = (code, over = {}) => ({
  title: `Thiết bị vệ sinh ${code} chính hãng`, short_description: `Thiết bị ${code} dùng cho phòng tắm gia đình, thông số theo trang chính thức.`, long_description: longOk(code),
  highlights: ['Thông số theo nhà sản xuất', 'Dễ vệ sinh'], seo_title: `Thiết bị vệ sinh ${code} chính hãng`, seo_description: `Thiết bị vệ sinh ${code}, thông số theo trang chính thức của nhà sản xuất, dùng cho phòng tắm gia đình.`,
  status: 'approved', authored_by: 'codex', evidence: { review: 'verified', qa_failures: [], unsupported_numbers: [] }, ...over,
})

describe('content acceptance (pure): rules can only lower a status', () => {
  const ctx = { productKey: 'MS885DW25', productTitle: 'Bàn cầu 1 khối', duplicates: 0, factNumbers: new Set(['722', '386', '546']) }
  it('a clean approved row stays approved and is not changed in substance', () => {
    const a = assessContent(goodRow('MS885DW25'), ctx)
    expect(a).toMatchObject({ lowered: false, failures: [] })
    expect(a.payload).toMatchObject({ status: 'approved', title: 'Thiết bị vệ sinh MS885DW25 chính hãng' })
    expect(a.payload.evidence).toMatchObject({ acceptance: 'content-acceptance/1', qa_failures: [] })
  })
  it('each rule lowers an approved row to a draft with its reason, and drops a field that breaks a length', () => {
    const lowered = (over, c = ctx) => assessContent(goodRow('MS885DW25', over), c)
    expect(lowered({ title: 'Bàn cầu một khối rất tốt' })).toMatchObject({ lowered: true, failures: ['title_missing_exact_code'] })
    expect(lowered({ long_description: longOk('MS885DW25', 'Đây là sản phẩm tốt nhất thị trường.') }).failures).toContain('unsupported_or_generic_claim')
    const short = lowered({ long_description: 'Quá ngắn.' })
    expect(short).toMatchObject({ lowered: true, failures: ['long_description_length'] })
    expect(short.payload.long_description).toBeNull() // never written: it would break the table constraint
    expect(lowered({}, { ...ctx, duplicates: 2 }).failures).toEqual(['generic_duplicate_long_description'])
    expect(lowered({ seo_title: 'ngắn' }).failures).toEqual(['seo_title_length'])
    expect(lowered({ seo_description: null }).failures).toEqual(['seo_description_missing'])
    expect(lowered({ highlights: [] }).failures).toEqual(['no_highlights'])
    expect(lowered({ evidence: { review: 'source_limited_editorial', qa_failures: [], unsupported_numbers: [] } }).failures).toEqual(['source_limited'])
    expect(lowered({ evidence: { qa_failures: ['number_not_in_evidence'], unsupported_numbers: [] } }).failures).toEqual(['number_not_in_evidence']) // the producer's own failure is kept
  })
  it('numbers: corroborated by the catalogue passes; uncorroborated blocks unless the producer attests its quote check, and is then only reported', () => {
    const withNumber = (evidence) => goodRow('MS885DW25', { long_description: longOk('MS885DW25', 'Chiều dài 722 mm và công suất 1700 W theo công bố.'), evidence })
    const noAttest = assessContent(withNumber({ review: 'verified' }), ctx)
    expect(noAttest).toMatchObject({ lowered: true, failures: ['number_not_in_evidence'], uncorroborated: ['1700'] }) // 722 is corroborated by the catalogue, 1700 is not
    const attested = assessContent(withNumber({ review: 'verified', qa_failures: [], unsupported_numbers: [] }), ctx)
    expect(attested).toMatchObject({ lowered: false, failures: [], uncorroborated: ['1700'] })
    const quoted = assessContent(withNumber({ quotes: ['Công suất 1700 W'] }), ctx)
    expect(quoted).toMatchObject({ lowered: false, uncorroborated: [] })
  })
  it('a draft is never raised, and a rejected row stays rejected', () => {
    expect(assessContent(goodRow('MS885DW25', { status: 'draft' }), ctx).payload.status).toBe('draft')
    expect(assessContent(goodRow('MS885DW25', { status: 'rejected', title: 'x' }), ctx).payload.status).toBe('rejected')
  })
})

describe('the pinned upload list (pure) and the lane requests', () => {
  const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
  const sha = (c) => c.repeat(64)
  it('parses one `<upload id> <sha256>` line per upload and refuses anything else', () => {
    expect(parseUploadList(`${id(1)} ${sha('a')}\n${id(2)} ${sha('B')}\n`)).toEqual([{ uploadId: id(1), bundleSha256: sha('a') }, { uploadId: id(2), bundleSha256: sha('b') }])
    expect(() => parseUploadList('')).toThrow('UPLOAD_LIST_EMPTY')
    expect(() => parseUploadList(`${id(1)} ${sha('a')}\n${id(1)} ${sha('b')}`)).toThrow('UPLOAD_LIST_DUPLICATE')
    expect(() => parseUploadList(`${id(1)} abc`)).toThrow('UPLOAD_LIST_LINE_INVALID')
    expect(() => parseUploadList(Array.from({ length: 61 }, (_, i) => `${id(i + 1)} ${sha('a')}`).join('\n'))).toThrow('UPLOAD_LIST_TOO_LONG')
  })
  it('the new operations are lane operations; the list is a pinned payload; the apply limit is a patch id', () => {
    expect(M2_OPERATIONS).toEqual(expect.arrayContaining(['m2-stage-uploads', 'm2-apply-staged']))
    expect(validateRequest({ operation: 'm2-stage-uploads' })).toBe('PAYLOAD_REQUIRED')
    expect(validateRequest({ operation: 'm2-stage-uploads', payloadGzB64: 'QUJD', payloadSha256: sha('a') })).toBeNull()
    expect(validateRequest({ operation: 'm2-apply-staged' })).toBeNull()
    expect(validateRequest({ operation: 'm2-apply-staged', patchId: '12' })).toBeNull()
    expect(validateRequest({ operation: 'm2-apply-staged', patchId: 'x' })).toBe('PATCH_ID_INVALID')
  })
})

const integrationUrl = process.env.CA_CANDIDATE_PG_URL || process.env.POSTGRES_SNAPSHOT_INTEGRATION_URL
const loopback = (() => { try { return ['localhost', '127.0.0.1', '::1'].includes(new URL(integrationUrl ?? '').hostname.replace(/^\[|\]$/g, '')) } catch { return false } })()
const shaN = (n) => String(n).repeat(64).slice(0, 64)
const page = (o) => ({ market: 'VN', parser: 'ca-official-parser/2', specs: [], features: [], finishes: [], images: [], description_chars: 0, ...o, canonical_url: o.url })
const OFFICIAL = [
  page({ brand: 'TOTO', source: 'vn.toto.com', url: 'https://vn.toto.com/ms885dw25/', page_sha256: shaN(1), page_title_code: 'MS885DW25', product_code: 'MS885DW25#XW', name: 'Bàn cầu 1 khối', list_price_vnd: 32233000, size: 'L722 x W386 x H546 (mm)', specs: [['Chất liệu', 'Sứ']] }),
  page({ brand: 'TOTO', source: 'vn.toto.com', url: 'https://vn.toto.com/tlg01309bb-6365/', page_sha256: shaN(3), page_title_code: 'TLG01309BB', product_code: 'TLG01309BB#PARENT', name: 'Vòi chậu gật gù nóng lạnh', list_price_vnd: 10231000, specs: [['Chất liệu', 'Đồng']] }),
  page({ brand: 'INAX', source: 'www.inax.com.vn', url: 'https://www.inax.com.vn/vi/products/toilet/bon-cau-1-khoi-ac-969vn/', site_section: 'toilet', page_sha256: shaN(8), product_code: 'AC-969VN', name: 'Bồn cầu 1 khối AC-969VN', specs: [['Chất liệu & Bề mặt', 'Sứ cao cấp']] }),
]
const LEGACY = [{ id: 1, sku: 'MS885DW25#XW', b: 'toto', pr: 24175000, lp: 32233000, sp: 24175000 }]
const COMMERCIAL = LEGACY.map((l) => ({ id: l.id, src: 'hita', pu: '2026-07-02T00:00:00+00:00', iu: null, slug: `legacy-${l.id}` }))
const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

describe.skipIf(!integrationUrl || !loopback)('M2 gap integration: stage many uploads with acceptance, apply staged in order (PostgreSQL, real plan DDL)', () => {
  const dbName = `ca_gap_${process.pid}`
  let admin, c, lock, keys
  const q = async (sql, p = []) => (await c.query(sql, p)).rows
  const upload = async (n, pkg, size = 400) => {
    const gz = gzipSync(JSON.stringify(pkg)); const b64 = gz.toString('base64'); const total = Math.ceil(b64.length / size)
    await q('delete from dpg_catalog.import_stage where upload_id = $1', [uid(n)])
    for (let i = 0; i < total; i++) await q('insert into dpg_catalog.import_stage(upload_id, seq, total, payload) values ($1,$2,$3,$4)', [uid(n), i, total, b64.slice(i * size, (i + 1) * size)])
    return createHash('sha256').update(gz).digest('hex')
  }
  const list = (pairs) => { const text = pairs.map(([n, s]) => `${uid(n)} ${s}`).join('\n'); return { payloadGzB64: gzipSync(text).toString('base64'), payloadSha256: createHash('sha256').update(text).digest('hex') } }
  const content = (label, rows) => ({ kind: 'content', producer: 'codex', version: 'gap/1', label, rows: rows.map(([product_key, payload]) => ({ key: { brand: 'TOTO', product_key }, payload })) })
  const pkg = (...patches) => ({ schema: PATCH_PACKAGE_SCHEMA, patches })

  beforeAll(async () => {
    lock = await lockCluster(integrationUrl)
    admin = new pg.Client({ connectionString: integrationUrl }); await admin.connect()
    await admin.query(`create database ${dbName}`)
    const u = new URL(integrationUrl); u.pathname = `/${dbName}`
    c = new pg.Client({ connectionString: u.toString() }); await c.connect()
    await loadFoundationSchema(c)
    await c.query(ddlSlices('test-ca-m1-admin', ['001-create-stage.sql']).join('\n').replaceAll('dpg_catalog_rw', 'public').replaceAll('dpg_catalog_ro', 'public'))
    await runStages(c, buildBundle({ official: OFFICIAL, legacy: LEGACY, commercial: COMMERCIAL, specs: {}, images: [], capturedOn: '2026-12-02' }))
    keys = (await q(`select product_key from dpg_catalog.product where brand = 'TOTO' and kind in ('item', 'set') order by product_key`)).map((r) => r.product_key)
  }, 120000)
  afterAll(async () => {
    await c?.end()
    await admin?.query(`drop database if exists ${dbName} with (force)`)
    await admin?.end()
    await unlockCluster(lock)
  })

  const status = async (key) => (await q(`select ct.status, ct.evidence -> 'qa_failures' as qa, ct.long_description from dpg_catalog.content ct join dpg_catalog.product p on p.id = ct.product_id where p.brand = 'TOTO' and p.product_key = $1`, [key]))[0]

  it('stages two uploads in one run in list order with acceptance, then applies exactly the patches up to a pilot id, then the rest', async () => {
    expect(keys.length).toBeGreaterThanOrEqual(2)
    const [k1, k2] = keys
    const a = await upload(1, pkg(content('gap-a', [[k1, goodRow(k1)]])))
    const b = await upload(2, pkg(content('gap-b', [[k2, goodRow(k2)]])))
    const r = await m2StageUploads(c, list([[1, a], [2, b]]))
    expect(r).toMatchObject({ uploads: 2, patches: 2 })
    expect(r.detail[0].patches[0]).toMatchObject({ status: 'staged', acceptance: { rows: 1, approved_in: 1, approved_out: 1, lowered: 0 } })
    const ids = r.detail.map((u) => u.patches[0].patch_id)
    const pilot = await m2ApplyStaged(c, { upTo: ids[0] })
    expect(pilot).toMatchObject({ staged: 1, applied: 1, halted_at: null })
    expect((await status(k1)).status).toBe('approved')
    expect(await status(k2)).toBeUndefined() // the second patch is still staged
    const rest = await m2ApplyStaged(c, {})
    expect(rest).toMatchObject({ staged: 1, applied: 1 })
    expect((await status(k2)).status).toBe('approved')
    expect(await m2ApplyStaged(c, {})).toMatchObject({ staged: 0, applied: 0, halted_at: null }) // nothing left: a replay is empty
  })

  it('a row copying another Card long text is staged as a draft with the reason; a number the catalogue cannot corroborate blocks an unattested row', async () => {
    const [k1, k2] = keys
    const copied = goodRow(k2, { long_description: (await status(k1)).long_description }) // identical to the long text already held by the first Card
    const unattested = goodRow(k2, { long_description: longOk(k2, 'Công suất 1700 W theo công bố.'), evidence: { review: 'verified' } })
    const d = await upload(3, pkg(content('gap-dup', [[k2, copied]])))
    const n = await upload(4, pkg(content('gap-num', [[k2, unattested]])))
    const r = await m2StageUploads(c, list([[3, d], [4, n]]))
    expect(r.detail[0].patches[0].acceptance).toMatchObject({ approved_in: 1, approved_out: 0, lowered: 1, by_reason: { generic_duplicate_long_description: 1 } })
    expect(r.detail[1].patches[0].acceptance).toMatchObject({ approved_in: 1, approved_out: 0, lowered: 1, by_reason: { number_not_in_evidence: 1 } })
    expect(await m2ApplyStaged(c, {})).toMatchObject({ staged: 2, applied: 2 })
    const s = await status(k2)
    expect(s.status).toBe('draft') // the later patch (numbers) is the one in force; neither could approve
    expect(s.qa).toContain('number_not_in_evidence')
  })

  it('one bad upload does not stop the others: the good ones are staged, the run fails naming the code', async () => {
    const [k1] = keys
    const g = await upload(5, pkg(content('gap-good', [[k1, goodRow(k1, { highlights: ['Dễ vệ sinh', 'Thông số theo nhà sản xuất'] })]])))
    await expect(m2StageUploads(c, list([[5, g], [6, shaN(9)]]))).rejects.toThrow('UPLOADS_FAILED:1/2 00000000=UPLOAD_NOT_FOUND')
    expect((await q(`select count(*)::int as n from dpg_catalog.patch where label = 'gap-good' and status = 'staged'`))[0].n).toBe(1)
    await expect(m2StageUploads(c, list([[5, shaN(7)]]))).rejects.toThrow('UPLOADS_FAILED:1/1 00000000=BUNDLE_SHA256_MISMATCH')
    await m2ApplyStaged(c, {})
  })

  it('the acceptance never raises a row and leaves an unresolved key to the engine', async () => {
    const r = await acceptContentRows(c, [{ key: { brand: 'TOTO', product_key: 'NO-SUCH-CARD' }, payload: goodRow('NO-SUCH-CARD') }])
    expect(r.summary).toMatchObject({ rows: 1, unresolved: 1, approved_in: 1, approved_out: 1, lowered: 0 })
    expect(r.rows[0].payload.status).toBe('approved')
  })
})
