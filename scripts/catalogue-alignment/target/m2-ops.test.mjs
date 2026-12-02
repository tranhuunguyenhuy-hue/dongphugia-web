// @vitest-environment node
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildBundle } from './build-import-bundle.mjs'
import { lockCluster, unlockCluster } from './cluster-lock.mjs'
import { runStages } from './import-lane.mjs'
import { loadFoundationSchema } from './load-schema.mjs'
import { m2ApplyPatch, m2Normalize, m2Rollback, m2Status } from './m2-ops.mjs'
import { applyPatch, stagePatch } from './patch-engine.mjs'

// The M2 lane operations against a real PostgreSQL with the REAL plan DDL and a real M1 catalogue loaded from importer fixtures that carry real-format spec lines.
const integrationUrl = process.env.CA_CANDIDATE_PG_URL || process.env.POSTGRES_SNAPSHOT_INTEGRATION_URL
const loopback = (() => { try { return ['localhost', '127.0.0.1', '::1'].includes(new URL(integrationUrl ?? '').hostname.replace(/^\[|\]$/g, '')) } catch { return false } })()
const sha = (n) => String(n).repeat(64).slice(0, 64)
const page = (o) => ({ market: 'VN', parser: 'ca-official-parser/2', specs: [], features: [], finishes: [], images: [], description_chars: 0, ...o, canonical_url: o.url })
const OFFICIAL = [
  page({ brand: 'TOTO', source: 'vn.toto.com', url: 'https://vn.toto.com/ms885dw25/', page_sha256: sha(1), page_title_code: 'MS885DW25', product_code: 'MS885DW25#XW', name: 'Bàn cầu 1 khối kèm nắp rửa điện tử WASHLET', list_price_vnd: 32233000,
    size: 'L722 x W386 x H546 (mm)', specs: [['Tâm xả', '305 (mm)'], ['Hệ thống xả', 'Torrnado'], ['Lượng nước xả', '4.5/3L'], ['Áp lực nước', '0.05 ~ 0.75 MPa'], ['Chất liệu', 'Sứ']] }),
  page({ brand: 'TOTO', source: 'vn.toto.com', url: 'https://vn.toto.com/tlg01309bb-6365/', page_sha256: sha(3), page_title_code: 'TLG01309BB', product_code: 'TLG01309BB#PARENT', name: 'Vòi chậu gật gù nóng lạnh', list_price_vnd: 10231000,
    specs: [['Áp lực nước', '0.05 ~ 1.0 MPa'], ['Chất liệu', 'Đồng mạ Niken-Crom']],
    finishes: [{ code: 'TLG01309BB#PARENT', label: 'Trắng bóng', list_price_vnd: 10231000 }, { code: 'TLG01309BB#MBL', label: 'Đen mờ', list_price_vnd: 15590000 }] }),
  page({ brand: 'INAX', source: 'www.inax.com.vn', url: 'https://www.inax.com.vn/vi/products/toilet/bon-cau-1-khoi-ac-969vn/', site_section: 'toilet', page_sha256: sha(8), product_code: 'AC-969VN', name: 'Bồn cầu 1 khối AC-969VN', type_label: 'Bàn cầu 1 khối', list_price_vnd: 6680000,
    specs: [['Lượng nước xả', 'Xả nhấn kép (Dual Flush): 4.5L (đại) / 3.0L (tiểu) siêu tiết kiệm'], ['Chất liệu & Bề mặt', 'Sứ cao cấp']] }),
]
const LEGACY = [{ id: 1, sku: 'MS885DW25#XW', b: 'toto', pr: 24175000, lp: 32233000, sp: 24175000 }, { id: 3, sku: 'TLG01309BB#MBL', b: 'toto', pr: 15590000 }]
const COMMERCIAL = LEGACY.map((l) => ({ id: l.id, src: 'hita', pu: '2026-07-02T00:00:00+00:00', iu: null, slug: `legacy-${l.id}` }))
const bundle = () => buildBundle({ official: OFFICIAL, legacy: LEGACY, commercial: COMMERCIAL, specs: {}, images: [], capturedOn: '2026-12-02' })

describe.skipIf(!integrationUrl || !loopback)('M2 lane operations (PostgreSQL, real plan DDL, fixture catalogue)', () => {
  const dbName = `ca_m2_${process.pid}`
  let admin, c, lock
  const q = async (sql, p = []) => (await c.query(sql, p)).rows
  const code = async (p) => { try { await p; return 'OK' } catch (e) { return e.message } }

  beforeAll(async () => {
    lock = await lockCluster(integrationUrl)
    admin = new pg.Client({ connectionString: integrationUrl }); await admin.connect()
    await admin.query(`create database ${dbName}`)
    const u = new URL(integrationUrl); u.pathname = `/${dbName}`
    c = new pg.Client({ connectionString: u.toString() }); await c.connect()
    await loadFoundationSchema(c)
    await runStages(c, bundle())
  }, 120000)
  afterAll(async () => {
    await c?.end()
    await admin?.query(`drop database if exists ${dbName} with (force)`)
    await admin?.end()
    await unlockCluster(lock)
  })

  it('status before anything: no values, no completed Card, the frozen-cohort targets are reported', async () => {
    const s = await m2Status(c)
    expect(s.completeness.total.cards).toBe(3) // item/set Cards of this fixture: the toilet, the faucet finish group and the INAX toilet
    expect(s.completeness.total.complete).toBe(0)
    expect(s.attribute_states).toEqual([])
    expect(s.progress.TOTO).toMatchObject({ target_cards: 901, needed: 631, complete: 0 })
  })

  it('normalises the official pages already in the database: dictionary, applicability and typed values with evidence, in three atomic batches', async () => {
    const steps = []
    const r = await m2Normalize(c, (x) => steps.push(x.step))
    expect(steps).toEqual(['dictionary', 'applicability', 'values'])
    expect(r.patches.dictionary).toMatchObject({ status: 'applied' })
    expect(r.patches.values).toMatchObject({ status: 'applied' })
    expect(r.by_state.conflict ?? 0).toBe(0)
    const v = async (code, key) => (await q(`select v.state, v.value_text, v.value_num::float as num, v.value_json, v.value_unit, v.raw_text, v.evidence from dpg_catalog.attribute_value v join dpg_catalog.sku s on s.id = v.sku_id where s.mfr_code = $1 and v.attribute_key = $2`, [code, key]))[0]
    expect(await v('MS885DW25#XW', 'install_form')).toMatchObject({ state: 'known', value_text: 'mot_khoi' })
    expect(await v('MS885DW25#XW', 'rough_in_mm')).toMatchObject({ num: 305, value_unit: 'mm', raw_text: '305 (mm)', evidence: { url: 'https://vn.toto.com/ms885dw25/', labels: ['Tâm xả'] } })
    expect(await v('MS885DW25#XW', 'flush_system')).toMatchObject({ value_text: 'Tornado', raw_text: 'Torrnado' })
    expect(await v('MS885DW25#XW', 'flush_volume')).toMatchObject({ value_json: { min: 3, max: 4.5, unit: 'L' } })
    expect(await v('MS885DW25#XW', 'dimensions')).toMatchObject({ value_json: { unit: 'mm', length: 722, width: 386, height: 546 } })
    expect(await v('AC-969VN', 'flush_volume')).toMatchObject({ value_json: { min: 3, max: 4.5, unit: 'L' } }) // INAX prose, still unambiguous
    expect(await v('AC-969VN', 'material')).toBeUndefined() // compound INAX label "Chất liệu & Bề mặt": not mapped, left unknown
    expect(await v('AC-969VN', 'rough_in_mm')).toBeUndefined() // no Tâm xả line: unknown, never invented
    expect(await v('TLG01309BB#MBL', 'water_type')).toMatchObject({ value_text: 'nong_lanh' })
  })

  it('replaying the normalisation changes nothing; the status reports essential coverage honestly (a SKU without a stated rough-in stays uncovered)', async () => {
    const batches = (await q(`select count(*)::int n from dpg_catalog.import_batch`))[0].n
    const again = await m2Normalize(c)
    expect(Object.values(again.patches).every((p) => p.noop === true)).toBe(true)
    expect((await q(`select count(*)::int n from dpg_catalog.import_batch`))[0].n).toBe(batches)
    const s = await m2Status(c)
    const toto = s.essential_by_attribute.filter((r) => r.brand === 'TOTO')
    expect(toto.find((r) => r.attribute_key === 'install_form')).toMatchObject({ required: 1, satisfied: 1 })
    expect(toto.find((r) => r.attribute_key === 'rough_in_mm')).toMatchObject({ required: 1, satisfied: 1 })
    expect(toto.find((r) => r.attribute_key === 'water_type')).toMatchObject({ required: 1, satisfied: 1 })
    expect(s.essential_by_attribute.find((r) => r.brand === 'INAX' && r.attribute_key === 'rough_in_mm')).toMatchObject({ required: 1, satisfied: 0 })
    expect(s.essential_by_sku.find((r) => r.brand === 'INAX')).toMatchObject({ skus_with_essentials: 1, skus_all_essentials_known: 0 })
    expect(s.essential_by_sku.find((r) => r.brand === 'TOTO')).toMatchObject({ skus_with_essentials: 2, skus_all_essentials_known: 2 })
  })

  it('Card completeness follows the Owner gates: values alone are not completion; content and media are separate gates', async () => {
    const s = await m2Status(c)
    expect(s.completeness.brands.TOTO).toMatchObject({ cards: 2, content: 0, media: 0, complete: 0 })
    expect(s.completeness.brands.TOTO.values).toBeGreaterThanOrEqual(1)
    expect(s.completeness.brands.TOTO.commerce).toBeGreaterThanOrEqual(1) // the exact-matched Card has a valid price
    expect(s.completeness.brands.TOTO.technical_ready).toBe(0) // the M1 listing rule also needs a selected image, which this fixture does not have: the gates stay separate and honest
    // approved content for one Card passes only the content gate
    const key = (await q(`select product_key from dpg_catalog.product where brand = 'TOTO' and kind in ('item','set') order by id limit 1`))[0].product_key
    const row = { key: { brand: 'TOTO', product_key: key }, payload: { title: 'Bàn cầu một khối TOTO MS885', short_description: 'Bàn cầu một khối kèm nắp rửa điện tử, xả xoáy.', long_description: 'x'.repeat(120), seo_title: 'Bàn cầu một khối TOTO MS885', seo_description: 'y'.repeat(80), status: 'approved', authored_by: 'codex' } }
    const staged = await stagePatch(c, { kind: 'content', producer: 'codex', label: 'content-pilot', version: 'v1', rows: [row] })
    expect(await m2ApplyPatch(c, staged.id)).toMatchObject({ status: 'applied', inserted: 1 })
    expect((await m2Status(c)).completeness.brands.TOTO).toMatchObject({ content: 1, media: 0, complete: 0 })
    expect(await code(m2ApplyPatch(c, 0))).toBe('PATCH_ID_INVALID')
  })

  it('media gate: a graded hero and three distinct useful gallery photos complete a Card; drawings and the hero itself do not count as gallery photos', async () => {
    const card = (await q(`select id::text as id from dpg_catalog.product where brand = 'TOTO' and kind in ('item','set') order by id limit 1`))[0].id
    const mk = (n, kind, extra = '') => `('${card}', 'https://cdn.example.test/${n}.jpg', 'manufacturer_site', 'manufacturer_authorized', 'photo', 'selected', '${kind}'${extra})`
    await q(`insert into dpg_catalog.media (product_id, url, source, rights, role, status, kind) values ${mk('a', 'photo')}, ${mk('b', 'detail')}, ${mk('c', 'technical_drawing')}`)
    expect((await m2Status(c)).completeness.brands.TOTO.media).toBe(0) // 2 gallery photos + a drawing, no hero
    await q(`insert into dpg_catalog.media (product_id, url, source, rights, role, status, kind, hero_grade) values ('${card}', 'https://cdn.example.test/hero.png', 'manufacturer_site', 'manufacturer_authorized', 'photo', 'selected', 'hero_master', 'A')`)
    expect((await m2Status(c)).completeness.brands.TOTO.media).toBe(0) // a master alone is not the listing hero, and there are still only 2 gallery photos
    await q(`insert into dpg_catalog.media (product_id, url, source, rights, role, status, kind, hero_grade, aspect) values ('${card}', 'https://cdn.example.test/hero-4x5.webp', 'manufacturer_site', 'manufacturer_authorized', 'photo', 'selected', 'listing_derivative', 'A', '4:5')`)
    expect((await m2Status(c)).completeness.brands.TOTO.media).toBe(0) // the 4:5 hero exists but still only 2 gallery photos
    await q(`insert into dpg_catalog.media (product_id, url, source, rights, role, status, kind) values ${mk('d', 'photo')}`)
    const s = await m2Status(c)
    expect(s.completeness.brands.TOTO).toMatchObject({ media: 1, content: 1 })
    expect(s.completeness.brands.TOTO.complete).toBe(1) // every gate now passes for that Card and all its SKUs
    expect(s.progress.TOTO.complete).toBe(1)
  })

  it('rollback undoes only patch-engine batches, latest first, and refuses an M1 batch', async () => {
    // park the manual media rows so the rollback sees a consistent state
    const before = (await m2Status(c)).attribute_states.length
    const r1 = await m2Rollback(c) // the content patch was the latest applied batch
    expect(r1.tables).toMatchObject({ content: { removed: 1 } })
    const r2 = await m2Rollback(c) // then the values
    expect(r2.tables.attribute_value.removed).toBeGreaterThan(0)
    expect((await m2Status(c)).attribute_states.length).toBeLessThan(before)
    await m2Rollback(c) // applicability
    await m2Rollback(c) // dictionary
    expect(await code(m2Rollback(c))).toMatch(/^LATEST_BATCH_IS_NOT_A_PATCH_BATCH/)
    // forward recovery: the same normalisation applies again from scratch
    expect((await m2Normalize(c)).patches.values).toMatchObject({ status: 'applied' })
  })

  it('a patch the producer staged is applied atomically through the same operation, and an unknown id is refused', async () => {
    expect(await code(m2ApplyPatch(c, 999999))).toBe('PATCH_NOT_FOUND')
    const staged = await stagePatch(c, { kind: 'attribute_value', producer: 'codex', label: 'codex-pilot', version: 'v1', rows: [
      { key: { brand: 'TOTO', mfr_code: 'MS885DW25#XW', attribute_key: 'weight_kg', source: 'official_pdf' }, payload: { value_num: 37, value_unit: 'kg', raw_text: '37 kg', evidence: { page: 126 } } },
    ] })
    expect(await applyPatch(c, staged.id)).toMatchObject({ status: 'applied', inserted: 1 })
    expect((await q(`select source, value_num::float as n from dpg_catalog.attribute_effective e join dpg_catalog.sku s on s.id = e.sku_id where s.mfr_code = 'MS885DW25#XW' and e.attribute_key = 'weight_kg'`))[0]).toEqual({ source: 'official_pdf', n: 37 })
  })
})
