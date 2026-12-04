// @vitest-environment node
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildBundle } from './build-import-bundle.mjs'
import { lockCluster, unlockCluster } from './cluster-lock.mjs'
import { runStages, validateRequest } from './import-lane.mjs'
import { loadFoundationSchema } from './load-schema.mjs'
import { buildLegacyRows, m2LegacyValues, parseLegacyPayload } from './m2-legacy.mjs'
import { m2Normalize, m2Rollback } from './m2-ops.mjs'

const pack = (data) => { const text = JSON.stringify(data); return { text, payloadGzB64: gzipSync(text).toString('base64'), payloadSha256: createHash('sha256').update(text, 'utf8').digest('hex') } }

describe('M2.2 DPG legacy gap fill (pure)', () => {
  it('parses strictly: ascending unique integer ids, string name, short (label, value) pairs', () => {
    expect(parseLegacyPayload('[[7,"Bồn cầu",[["Tâm xả","300mm"]]],[9,"Vòi",[]]]')).toEqual([
      { legacy_product_id: 7, name: 'Bồn cầu', specs: [['Tâm xả', '300mm']] }, { legacy_product_id: 9, name: 'Vòi', specs: [] }])
    for (const bad of ['not json', '[]', '{}', '[[7,"a"]]', '[[7.5,"a",[]]]', '[[9,"a",[]],[7,"b",[]]]', '[[7,"a",[]],[7,"b",[]]]', '[[7,5,[]]]', '[[7,"a",[["x"]]]]', '[[7,"a",[["x",5]]]]', '[[7,"a","nope"]]']) expect(() => parseLegacyPayload(bad), bad).toThrow()
  })
  it('never stages a value beside one the manufacturer states; counts the unlinked; refuses ambiguous or shared links', () => {
    const sku = (id, code, official = [], occupied = []) => ({ legacy_product_id: id, sku_id: id, brand: 'INAX', market: 'VN', mfr_code: code, type48: 'T01.01', official, occupied })
    const p = (id, specs) => ({ legacy_product_id: id, name: 'Bồn cầu 1 khối', specs })
    const out = buildLegacyRows([p(1, [['Tâm xả', '300mm']]), p(2, [['Tâm xả', '305mm']]), p(3, [['Tâm xả', '250mm']])], [sku(1, 'A'), sku(2, 'B', ['rough_in_mm'])])
    expect(out.unlinked).toEqual([3])
    const keys = out.rows.map((r) => `${r.key.mfr_code}:${r.key.attribute_key}:${r.key.source}`)
    expect(keys).toContain('A:rough_in_mm:dpg_legacy')
    expect(keys).not.toContain('B:rough_in_mm:dpg_legacy') // the official page already states B's rough-in
    expect(() => buildLegacyRows([p(1, [])], [sku(1, 'A'), sku(1, 'B')])).toThrow('AMBIGUOUS_LEGACY_LINK')
    expect(() => buildLegacyRows([p(1, []), p(2, [])], [sku(1, 'A'), sku(2, 'A')])).toThrow('TWO_LEGACY_PRODUCTS_ONE_SKU')
    const existingLegacy = buildLegacyRows([p(1, [['Tâm xả', '300mm']])], [sku(1, 'A', [], ['rough_in_mm'])])
    expect(existingLegacy.rows.map((r) => r.key.attribute_key)).not.toContain('rough_in_mm') // preserve the existing legacy value while allowing an unrelated missing fact
    expect(existingLegacy.unlinked).toEqual([])
  })
  it('the lane request needs the payload and its sha256 for m2-legacy-values', () => {
    const x = pack([[1, 'a', []]])
    expect(validateRequest({ operation: 'm2-legacy-values' })).toBe('PAYLOAD_REQUIRED')
    expect(validateRequest({ operation: 'm2-legacy-values', payloadGzB64: x.payloadGzB64, payloadSha256: x.payloadSha256 })).toBeNull()
  })
})

const integrationUrl = process.env.CA_CANDIDATE_PG_URL || process.env.POSTGRES_SNAPSHOT_INTEGRATION_URL
const loopback = (() => { try { return ['localhost', '127.0.0.1', '::1'].includes(new URL(integrationUrl ?? '').hostname.replace(/^\[|\]$/g, '')) } catch { return false } })()
const sha = (n) => String(n).repeat(64).slice(0, 64)
const page = (o) => ({ market: 'VN', parser: 'ca-official-parser/2', specs: [], features: [], finishes: [], images: [], description_chars: 0, ...o, canonical_url: o.url })
const OFFICIAL = [
  page({ brand: 'TOTO', source: 'vn.toto.com', url: 'https://vn.toto.com/ms885dw25/', page_sha256: sha(1), page_title_code: 'MS885DW25', product_code: 'MS885DW25#XW', name: 'Bàn cầu 1 khối kèm nắp rửa điện tử WASHLET', list_price_vnd: 32233000,
    size: 'L722 x W386 x H546 (mm)', specs: [['Tâm xả', '305 (mm)']] }),
  page({ brand: 'INAX', source: 'www.inax.com.vn', url: 'https://www.inax.com.vn/vi/products/toilet/bon-cau-1-khoi-ac-969vn/', site_section: 'toilet', page_sha256: sha(8), product_code: 'AC-969VN', name: 'Bồn cầu 1 khối AC-969VN', type_label: 'Bàn cầu 1 khối', list_price_vnd: 6680000,
    specs: [['Chất liệu & Bề mặt', 'Sứ cao cấp']] }),
  page({ brand: 'INAX', source: 'www.inax.com.vn', url: 'https://www.inax.com.vn/vi/products/toilet/bon-cau-ac-4005vn/', site_section: 'toilet', page_sha256: sha(9), product_code: 'AC-4005VN', name: 'Bồn cầu 2 khối AC-4005VN', type_label: 'Bàn cầu 2 khối', list_price_vnd: 5000000,
    specs: [['Tâm xả', '250-300mm']] }),
]
const LEGACY = [{ id: 1, sku: 'MS885DW25#XW', b: 'toto', pr: 24175000, lp: 32233000, sp: 24175000 }, { id: 8, sku: 'AC-969VN', b: 'inax', pr: 6680000 }, { id: 9, sku: 'AC-4005VN', b: 'inax', pr: 5000000 }]
const COMMERCIAL = LEGACY.map((l) => ({ id: l.id, src: 'hita', pu: '2026-07-02T00:00:00+00:00', iu: null, slug: `legacy-${l.id}` }))

describe.skipIf(!integrationUrl || !loopback)('M2.2 DPG legacy gap fill (PostgreSQL, real plan DDL, fixture catalogue)', () => {
  const dbName = `ca_m2l_${process.pid}`
  let admin, c, lock
  const q = async (sql, p = []) => (await c.query(sql, p)).rows
  const rough = async (code) => (await q(`select e.source, e.state, e.value_num::float as num, e.evidence from dpg_catalog.attribute_effective e join dpg_catalog.sku s on s.id = e.sku_id where s.mfr_code = $1 and e.attribute_key = 'rough_in_mm'`, [code]))[0]
  const payload = (inaxRough, totoRough) => pack([[1, 'Bàn cầu 1 khối kèm nắp rửa điện tử WASHLET', [['Tâm xả', totoRough]]], [8, 'Bồn cầu 1 khối AC-969VN', [['Tâm xả', inaxRough], ['Màu sắc', 'Trắng']]], [999, 'Không có trong danh mục', [['Tâm xả', '300mm']]]])

  beforeAll(async () => {
    lock = await lockCluster(integrationUrl)
    admin = new pg.Client({ connectionString: integrationUrl }); await admin.connect()
    await admin.query(`create database ${dbName}`)
    const u = new URL(integrationUrl); u.pathname = `/${dbName}`
    c = new pg.Client({ connectionString: u.toString() }); await c.connect()
    await loadFoundationSchema(c)
    await runStages(c, buildBundle({ official: OFFICIAL, legacy: LEGACY, commercial: COMMERCIAL, specs: {}, images: [], capturedOn: '2026-12-02' }))
    await m2Normalize(c)
  }, 120000)
  afterAll(async () => {
    await c?.end()
    await admin?.query(`drop database if exists ${dbName} with (force)`)
    await admin?.end()
    await unlockCluster(lock)
  })

  it('before the fill the INAX toilet has no rough-in (the official page does not state it) and the TOTO one has the official value', async () => {
    expect(await rough('AC-969VN')).toBeUndefined()
    expect(await rough('MS885DW25#XW')).toMatchObject({ source: 'official_page', num: 305 })
  })

  it('fills only the gap: the INAX rough-in comes from the legacy line with its evidence; the TOTO one is left to the official page', async () => {
    const r = await m2LegacyValues(c, payload('300mm', '350mm'))
    expect(r).toMatchObject({ payload_products: 3, unlinked: 1, patch: { status: 'applied' } })
    expect(r.by_attribute.rough_in_mm).toBe(1)
    expect(await rough('AC-969VN')).toMatchObject({ source: 'dpg_legacy', state: 'known', num: 300, evidence: { source: 'dpg_legacy', legacy_product_id: 8, labels: ['Tâm xả'] } })
    expect(await rough('MS885DW25#XW')).toMatchObject({ source: 'official_page', num: 305 }) // never overridden, never duplicated
    expect((await q(`select count(*)::int n from dpg_catalog.attribute_value v join dpg_catalog.sku s on s.id = v.sku_id where s.mfr_code = 'MS885DW25#XW' and v.source = 'dpg_legacy' and v.attribute_key = 'rough_in_mm'`))[0].n).toBe(0)
  })

  it('an official range ("250-300mm") is stated but not one figure: it stays unknown with its reason and a legacy single value is never staged beside it', async () => {
    expect(await rough('AC-4005VN')).toMatchObject({ source: 'official_page', state: 'unknown', evidence: { reason: 'range_not_modelled' } })
    await m2LegacyValues(c, pack([[1, 'x', []], [9, 'Bồn cầu 2 khối AC-4005VN', [['Tâm xả', '300mm']]]]))
    expect(await rough('AC-4005VN')).toMatchObject({ source: 'official_page', state: 'unknown' })
    expect((await q(`select count(*)::int n from dpg_catalog.attribute_value v join dpg_catalog.sku s on s.id = v.sku_id where s.mfr_code = 'AC-4005VN' and v.source = 'dpg_legacy' and v.attribute_key = 'rough_in_mm'`))[0].n).toBe(0)
  })

  it('replaying the same payload changes nothing; a corrected legacy line updates only that value with its before-image; rollback restores the gap', async () => {
    const batches = (await q(`select count(*)::int n from dpg_catalog.import_batch`))[0].n
    expect((await m2LegacyValues(c, payload('300mm', '350mm'))).patch).toMatchObject({ existing: true })
    expect((await q(`select count(*)::int n from dpg_catalog.import_batch`))[0].n).toBe(batches)
    const fixed = await m2LegacyValues(c, payload('305mm', '350mm'))
    expect(fixed.patch).toMatchObject({ status: 'applied', updated: 1 })
    expect(await rough('AC-969VN')).toMatchObject({ source: 'dpg_legacy', num: 305 })
    await m2Rollback(c)
    expect(await rough('AC-969VN')).toMatchObject({ source: 'dpg_legacy', num: 300 })
  })
})
