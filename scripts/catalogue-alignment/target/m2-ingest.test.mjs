// @vitest-environment node
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { lockCluster, unlockCluster } from './cluster-lock.mjs'
import { validateRequest } from './import-lane.mjs'
import { loadReadinessSchema, loadT10PartEligibilitySchema, restoreReadinessSchemaViews } from './load-schema.mjs'
import { encodePayload } from '../handoff/ingest-payload.mjs'
import { INGEST_SCHEMA, READ_SCHEMA, m2Ingest, m2ItemRead, validateItem, validatePackage, validateReadRequest, validateStatusChange } from './m2-ingest.mjs'
import { M2_OPERATIONS, m2Rollback } from './m2-ops.mjs'

const SHA = (c) => c.repeat(64)
const item = (over = {}) => ({
  brand: 'TOTO',
  source: { kind: 'product_page', authority: 'manufacturer', url: 'https://vn.toto.com/products/ms885dw25/', captured_on: '2026-12-02', content_sha256: SHA('a') },
  product: { product_key: 'MS885DW25', official_title: 'Bàn cầu một khối MS885DW25', display_name: 'Bàn cầu một khối', type48: 'T04.01' },
  sku: { mfr_code: 'MS885DW25#XW', option_label: 'Trắng', is_option: true },
  codes: [{ raw_code: 'MS885DW25#XW', role: 'primary' }, { raw_code: 'MS885DW25', role: 'page_title' }],
  ...over,
})
const inaxItem = (over = {}) => ({
  brand: 'INAX',
  source: { kind: 'product_page', authority: 'manufacturer', url: 'https://www.inax.com.vn/vi/products/toilet/ac-969vn/', captured_on: '2026-12-02', content_sha256: SHA('b') },
  product: { product_key: 'AC-969VN', official_title: 'Bồn cầu một khối AC-969VN', type48: 'T04.01' },
  sku: { mfr_code: 'AC-969VN' },
  ...over,
})
const dpgItem = (over = {}) => ({ // DPG-only: the product exists on the legacy website, no manufacturer page was captured
  brand: 'TOTO',
  source: { kind: 'legacy_export', authority: 'dpg_legacy', url: 'https://www.dongphugia.vn/bon-cau-dp-only-001', captured_on: '2026-12-03', content_sha256: SHA('7') },
  product: { product_key: 'DP-ONLY-001', official_title: 'Bồn cầu DP-ONLY-001', display_name: 'Bồn cầu DP-ONLY-001', type48: 'T04.01' },
  sku: { mfr_code: 'DP-ONLY-001', dimensions: '700 x 380 x 780 mm' },
  codes: [{ raw_code: 'DPONLY001-OLD', role: 'legacy_dpg' }],
  legacy: [{ legacy_product_id: 910001, legacy_slug: 'bon-cau-dp-only-001', match: 'exact', rule: 'DPG legacy product row is the identity of this option (no manufacturer page)' }],
  ...over,
})
const pkg = (over = {}) => ({ schema: INGEST_SCHEMA, label: 'pilot-two-brands', producer: 'codex', items: [item(), inaxItem()], ...over })
const payload = (obj) => { const text = JSON.stringify(obj); return { payloadGzB64: gzipSync(text).toString('base64'), payloadSha256: createHash('sha256').update(text).digest('hex') } }

describe('m2-ingest (pure): closed shapes, reasons by row, lane request', () => {
  it('a good item and a good package are accepted', () => {
    expect(validateItem(item())).toEqual([])
    expect(validateItem(inaxItem())).toEqual([])
    expect(validatePackage(pkg())).toEqual([])
  })
  it('refuses unknown fields, bad keys and anything the evidence rules forbid, with a reason per row', () => {
    expect(validateItem(item({ price: 1 }))).toContain('FIELD_NOT_ALLOWED:item.price')
    expect(validateItem(item({ brand: 'toto' }))).toContain('BRAND_INVALID')
    expect(validateItem(item({ source: { ...item().source, authority: 'dpg_legacy' } }))).toContain('SOURCE_KIND_INVALID') // legacy evidence is a legacy_export, a manufacturer page is not
    expect(validateItem(item({ source: { ...item().source, authority: 'someone' } }))).toContain('SOURCE_AUTHORITY_INVALID')
    expect(validateItem(item({ source: { ...item().source, url: 'http://vn.toto.com/x' } }))).toContain('SOURCE_URL_INVALID')
    expect(validateItem(item({ source: { ...item().source, content_sha256: 'abc' } }))).toContain('SOURCE_SHA256_INVALID')
    expect(validateItem(item({ product: { ...item().product, kind: 'kitchen_out_of_scope' } }))).toContain('PRODUCT_KIND_INVALID')
    expect(validateItem(item({ product: { ...item().product, type48: 'bathroom' } }))).toContain('TYPE48_INVALID')
    expect(validateItem(item({ product: { product_key: 'TYPE-PENDING', expected_type48: null } }))).toEqual([])
    expect(validateItem(item({ product: { product_key: 'TYPE-PENDING', expected_type48: 'bathroom' } }))).toContain('EXPECTED_TYPE48_INVALID')
    expect(validateItem(item({ sku: { mfr_code: 'AB CD' } }))).toContain('MFR_CODE_INVALID')
    expect(validateItem(item({ sku: { mfr_code: 'TLG01309BB#PARENT' } }))).toContain('MFR_CODE_INVALID')
    expect(validateItem(item({ sku: { mfr_code: 'X1', msrp_vnd: 5 } }))).toContain('FIELD_NOT_ALLOWED:sku.msrp_vnd') // prices are never item fields
    expect(validateItem(item({ codes: [{ raw_code: 'X1', role: 'legacy' }] }))).toContain('CODE_ROLE_INVALID')
    expect(validateItem({ brand: 'TOTO', codes: [{ raw_code: 'X1' }] })).toEqual(expect.arrayContaining(['PRODUCT_REQUIRED', 'CODES_REQUIRE_SKU']))
  })
  it('the package carries a label, a producer, a known schema and a known patch kind', () => {
    expect(validatePackage(pkg({ schema: 'x' }))).toContainEqual({ stage: 'package', reason: 'SCHEMA_INVALID' })
    expect(validatePackage(pkg({ label: 'Bad Label' }))).toContainEqual({ stage: 'package', reason: 'LABEL_INVALID' })
    expect(validatePackage(pkg({ producer: 'human' }))).toContainEqual({ stage: 'package', reason: 'PRODUCER_INVALID' })
    expect(validatePackage({ schema: INGEST_SCHEMA, label: 'empty-package', producer: 'codex' })).toEqual([{ stage: 'package', reason: 'PACKAGE_EMPTY' }])
    expect(validatePackage(pkg({ patches: [{ kind: 'sql', label: 'x-1', version: 'v1', rows: [{ key: {}, payload: {} }] }] }))).toContainEqual({ stage: 'patch:1', reason: 'PATCH_KIND_NOT_SUPPORTED' })
    expect(validatePackage(pkg({ items: [item(), 5] }))).toContainEqual({ stage: 'items', seq: 1, reason: 'ITEM_NOT_AN_OBJECT' })
  })
  it('the read request is closed and bounded; the lane treats the three operations as pinned-payload operations', () => {
    expect(validateReadRequest({ schema: READ_SCHEMA, items: [{ brand: 'TOTO', code: 'MS885DW25#XW' }] })).toEqual([])
    expect(validateReadRequest({ schema: READ_SCHEMA, items: [] })).toEqual(['READ_REQUEST_INVALID'])
    expect(validateReadRequest({ schema: READ_SCHEMA, items: [{ brand: 'TOTO', code: '' }] })).toEqual(['ITEM_1_INVALID'])
    expect(M2_OPERATIONS).toEqual(expect.arrayContaining(['m2-ingest-check', 'm2-ingest', 'm2-item-read']))
    for (const operation of ['m2-ingest-check', 'm2-ingest', 'm2-item-read']) {
      expect(validateRequest({ operation })).toBe('PAYLOAD_REQUIRED')
      expect(validateRequest({ operation, payloadGzB64: 'QUJD', payloadSha256: SHA('a') })).toBeNull()
    }
  })
})

describe('m2-ingest (pure): DPG-only evidence, legacy mapping, aliases, regroup, status changes', () => {
  const dpg = () => dpgItem()
  it('a DPG-only item (legacy_export evidence, legacy link, legacy_dpg alias) is a valid item; the shapes are closed', () => {
    expect(validateItem(dpg())).toEqual([])
    expect(validateItem(dpgItem({ source: { ...dpgItem().source, kind: 'product_page' } }))).toContain('SOURCE_KIND_INVALID')
    expect(validateItem(dpgItem({ legacy: [{ legacy_product_id: 0, legacy_slug: 'x y', match: 'maybe' }] }))).toEqual(expect.arrayContaining(['LEGACY_PRODUCT_ID_INVALID', 'LEGACY_SLUG_INVALID', 'LEGACY_MATCH_INVALID', 'LEGACY_RULE_REQUIRED']))
    expect(validateItem(dpgItem({ legacy: [{ legacy_product_id: 1, legacy_slug: 'a', match: 'exact', rule: 'r', price: 5 }] }))).toContain('FIELD_NOT_ALLOWED:legacy.price')
    expect(validateItem({ brand: 'TOTO', product: dpg().product, legacy: [{ legacy_product_id: 1, legacy_slug: 'a', match: 'exact', rule: 'r' }] })).toContain('LEGACY_REQUIRES_SKU')
  })
  it('the identity code of an option stays its primary code; an alias move names the option it leaves', () => {
    expect(validateItem(dpgItem({ codes: [{ raw_code: 'DP-ONLY-001', role: 'legacy_dpg' }] }))).toContain('MFR_CODE_MUST_STAY_PRIMARY')
    expect(validateItem(dpgItem({ codes: [{ raw_code: 'dp-only-001', move_from: 'OTHER' }] }))).toContain('MFR_CODE_MUST_STAY_PRIMARY')
    expect(validateItem(dpgItem({ codes: [{ raw_code: 'OLD-1', role: 'legacy_dpg', move_from: 'OTHER-1' }] }))).toEqual([])
  })
  it('a regroup names the Card it leaves and the evidence for it', () => {
    expect(validateItem(dpgItem({ sku: { mfr_code: 'DP-ONLY-001', regroup: { from_product_key: 'OLD-CARD', reason: 'same product, official page lists both colours' } } }))).toEqual([])
    expect(validateItem(dpgItem({ sku: { mfr_code: 'DP-ONLY-001', regroup: { from_product_key: 'OLD-CARD' } } }))).toContain('REGROUP_REASON_REQUIRED')
    expect(validateItem(dpgItem({ sku: { mfr_code: 'DP-ONLY-001', regroup: { reason: 'x' } } }))).toContain('REGROUP_FROM_INVALID')
  })
  it('a status change names ONE exact option, a target and the reason; there is no "all" form', () => {
    const ok = { brand: 'TOTO', mfr_code: 'DP-ONLY-001', to: 'active', reason: 'passes readiness' }
    expect(validateStatusChange(ok)).toEqual([])
    expect(validateStatusChange({ ...ok, to: 'deleted' })).toContain('STATUS_TARGET_INVALID')
    expect(validateStatusChange({ ...ok, reason: undefined })).toContain('STATUS_REASON_REQUIRED')
    expect(validateStatusChange({ ...ok, mfr_code: '*' })).toEqual([]) // shape only: '*' is just a code that will not resolve
    expect(validateStatusChange({ ...ok, where: 'all' })).toContain('FIELD_NOT_ALLOWED:status_changes.where')
    expect(validatePackage({ schema: INGEST_SCHEMA, label: 'status-only-package', producer: 'codex', status_changes: [ok] })).toEqual([])
    expect(validatePackage({ schema: INGEST_SCHEMA, label: 'status-only-package', producer: 'codex', status_changes: [{ ...ok, to: 'x' }] })).toContainEqual({ stage: 'status', seq: 0, reason: 'STATUS_TARGET_INVALID' })
  })
  it('the read request takes one lookup key per item: a code (with its brand), an old slug or an old id', () => {
    expect(validateReadRequest({ schema: READ_SCHEMA, items: [{ brand: 'TOTO', code: 'A1' }, { legacy_slug: 'bon-cau-x' }, { legacy_product_id: 910001, brand: 'TOTO' }] })).toEqual([])
    expect(validateReadRequest({ schema: READ_SCHEMA, items: [{ code: 'A1' }, { brand: 'TOTO', code: 'A1', legacy_slug: 'x' }, { legacy_slug: 'a b' }, { legacy_product_id: 1.5 }] })).toEqual(['ITEM_1_INVALID', 'ITEM_2_INVALID', 'ITEM_3_INVALID', 'ITEM_4_INVALID'])
  })
})

describe('the published examples are executable', () => {
  const read = (f) => JSON.parse(readFileSync(new URL(`../../../docs/project-ca/handoff/examples/${f}`, import.meta.url), 'utf8'))
  it('the example package validates and encodes into the pinned payload the lane decodes; so does the read request', () => {
    const e = encodePayload(read('ingest.example.json'))
    expect(e.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(e.b64.length).toBeLessThan(56000)
    expect(validatePackage(read('ingest.example.json'))).toEqual([])
    expect(encodePayload(read('item-read.example.json')).b64).toMatch(/^[A-Za-z0-9+/]+={0,2}$/)
    for (const f of ['ingest-dpg-only.example.json', 'status-activate.example.json']) { expect(validatePackage(read(f))).toEqual([]); expect(encodePayload(read(f)).b64.length).toBeLessThan(56000) }
    expect(validateReadRequest(read('item-read-legacy.example.json'))).toEqual([])
    expect(() => encodePayload({ schema: INGEST_SCHEMA, label: 'x' })).toThrow(/INVALID/)
    expect(() => encodePayload({ schema: 'other' })).toThrow('INVALID:SCHEMA_UNKNOWN')
  })
})

const integrationUrl = process.env.CA_CANDIDATE_PG_URL || process.env.POSTGRES_SNAPSHOT_INTEGRATION_URL
const loopback = (() => { try { return ['localhost', '127.0.0.1', '::1'].includes(new URL(integrationUrl ?? '').hostname.replace(/^\[|\]$/g, '')) } catch { return false } })()

describe.skipIf(!integrationUrl || !loopback)('m2-ingest (PostgreSQL, real plan DDL): dry-run, atomic apply, replay, update, refusal, rollback, read contract', () => {
  const dbName = `ca_ingest_${process.pid}`
  let admin, c, lock, withPatches
  const q = async (sql, p = []) => (await c.query(sql, p)).rows
  const n = async (table) => (await q(`select count(*)::int as n from dpg_catalog.${table}`))[0].n
  const counts = async () => ({ source: await n('source_document'), product: await n('product'), sku: await n('sku'), code: await n('code'), batch: await n('import_batch'), patch: await n('patch') })
  const ingest = (obj, dryRun = false) => m2Ingest(c, payload(obj), () => {}, { dryRun })

  beforeAll(async () => {
    lock = await lockCluster(integrationUrl)
    admin = new pg.Client({ connectionString: integrationUrl }); await admin.connect()
    await admin.query(`create database ${dbName}`)
    const u = new URL(integrationUrl); u.pathname = `/${dbName}`
    c = new pg.Client({ connectionString: u.toString() }); await c.connect()
    await loadReadinessSchema(c) // the CURRENT TEST contract: every apply step of the reviewed plans up to the D07 correction
    await q(`insert into dpg_catalog.brand (code, name) values ('TOTO', 'TOTO'), ('INAX', 'INAX') on conflict do nothing`)
  }, 120000)
  afterAll(async () => {
    await c?.end()
    await admin?.query(`drop database if exists ${dbName} with (force)`)
    await admin?.end()
    await unlockCluster(lock)
  })

  it('a dry run runs every check and write, reports what it would change and keeps NOTHING', async () => {
    const before = await counts()
    const r = await ingest(pkg(), true)
    expect(r).toMatchObject({ status: 'validated', dry_run: true, would_change: true })
    expect(r.stages[0].parts.map((p) => [p.table, p.inserted])).toEqual([['source_document', 2], ['product', 2], ['sku', 2], ['code', 3]])
    expect(await counts()).toEqual(before)
  })

  it('applies both brands in ONE batch: new options are held, codes are exact, a replay changes nothing', async () => {
    const before = await counts()
    const r = await ingest(pkg())
    expect(r).toMatchObject({ status: 'applied', noop: false })
    const after = await counts()
    expect(after).toMatchObject({ source: 2, product: 2, sku: 2, code: 3, batch: before.batch + 1 })
    expect((await q(`select status, is_option from dpg_catalog.sku where mfr_code = 'MS885DW25#XW'`))[0]).toEqual({ status: 'held', is_option: true }) // never visible until activated
    expect((await q(`select code_key, role from dpg_catalog.code where brand = 'TOTO' order by code_key`)).map((x) => x.code_key)).toEqual(['MS885DW25', 'MS885DW25#XW'])
    expect((await q(`select count(*)::int as n from dpg_catalog.change_log where batch_id = (select max(id) from dpg_catalog.import_batch)`))[0].n).toBe(9)
    const replay = await ingest(pkg())
    expect(replay).toMatchObject({ status: 'applied', noop: true })
    expect(await counts()).toEqual(after) // no new batch, no new row
  })

  it('an update keeps every field the row does not name and logs the before-image', async () => {
    const r = await ingest(pkg({ label: 'update-title', items: [{ brand: 'TOTO', product: { product_key: 'MS885DW25', display_name: 'Bàn cầu một khối nắp êm' }, sku: { mfr_code: 'MS885DW25#XW', dimensions: '722 x 386 x 546 mm' } }] }))
    expect(r).toMatchObject({ status: 'applied', noop: false })
    const p = (await q(`select official_title, display_name, type48, source_document_id from dpg_catalog.product where product_key = 'MS885DW25'`))[0]
    expect(p).toMatchObject({ official_title: 'Bàn cầu một khối MS885DW25', display_name: 'Bàn cầu một khối nắp êm', type48: 'T04.01' }) // absent fields kept
    expect(p.source_document_id).not.toBeNull()
    expect((await q(`select option_label, dimensions, status from dpg_catalog.sku where mfr_code = 'MS885DW25#XW'`))[0]).toEqual({ option_label: 'Trắng', dimensions: '722 x 386 x 546 mm', status: 'held' })
    const logged = await q(`select table_name, op, before->>'display_name' as was from dpg_catalog.change_log where batch_id = (select max(id) from dpg_catalog.import_batch) and table_name = 'product'`)
    expect(logged).toEqual([{ table_name: 'product', op: 'update', was: 'Bàn cầu một khối' }])
  })

  it('a taxonomy fill refuses a stale null base when another write has already filled type48', async () => {
    const before = await counts()
    const stale = pkg({ label: 'taxonomy-stale-type48', items: [{ brand: 'TOTO', product: { product_key: 'MS885DW25', type48: 'T04.01', expected_type48: null } }] })
    const r = await ingest(stale)
    expect(r).toMatchObject({ status: 'rejected', stage: 'items', rejected: [{ seq: 0, reason: 'PRODUCT_TYPE_STALE_BASE', part: 'product' }] })
    expect(await counts()).toEqual(before)
    expect((await q(`select type48 from dpg_catalog.product where product_key = 'MS885DW25'`))[0].type48).toBe('T04.01')
  })

  it('replays a guarded type-only fill without writing and refuses a changed or missing target', async () => {
    await q("update dpg_catalog.product set type48 = null where product_key = 'MS885DW25'")
    const input = pkg({ label: 'ca647-guarded-type-fill', items: [{
      brand: 'TOTO', product: { product_key: 'MS885DW25', type48: 'T04.01', expected_type48: null },
    }] })
    const before = await counts()
    expect(await ingest(input, true)).toMatchObject({ status: 'validated', would_change: true })
    expect(await counts()).toEqual(before)
    const applied = await ingest(input)
    expect(applied).toMatchObject({ status: 'applied', noop: false })
    const after = await counts()
    expect(await ingest(input)).toMatchObject({ status: 'applied', noop: true, batch_id: null })
    expect(await counts()).toEqual(after)
    const changed = pkg({ ...input, items: [{ brand: 'TOTO', product: { ...input.items[0].product, type48: 'T01' } }] })
    expect(await ingest(changed)).toMatchObject({ status: 'rejected', rejected: [{ reason: 'PRODUCT_TYPE_STALE_BASE' }] })
    await q("update dpg_catalog.product set type48 = null where product_key = 'MS885DW25'")
    expect(await ingest(input)).toMatchObject({ status: 'rejected', rejected: [{ reason: 'PRODUCT_TYPE_STALE_BASE' }] })
    const missing = pkg({ ...input, items: [{ brand: 'INAX', product: { ...input.items[0].product, product_key: 'MISSING' } }] })
    expect(await ingest(missing)).toMatchObject({ status: 'rejected', rejected: [{ reason: 'PRODUCT_TYPE_TARGET_MISSING' }] })
    expect(await counts()).toEqual(after)
    await q("update dpg_catalog.product set type48 = 'T04.01' where product_key = 'MS885DW25'")
  })

  it('guards and replays a reviewed R3 kind correction without reassigning any SKU', async () => {
    const key = 'CA647-R3-FIXTURE'
    expect(await ingest(pkg({ label: 'ca647-r3-fixture', items: [{
      brand: 'INAX', product: { product_key: key, official_title: 'Lõi van sen', kind: 'item' },
      sku: { mfr_code: key },
    }] }))).toMatchObject({ status: 'applied', noop: false })
    const input = pkg({ label: 'ca647-r3-guarded-fill', items: [{
      brand: 'INAX', product: { product_key: key, type48: 'T10.12', expected_type48: null, kind: 'part', expected_kind: 'item' },
    }] })
    await q("update dpg_catalog.product set kind = 'set' where product_key = $1", [key])
    expect(await ingest(input)).toMatchObject({ status: 'rejected', rejected: [{ reason: 'PRODUCT_KIND_STALE_BASE' }] })
    await q("update dpg_catalog.product set kind = 'item' where product_key = $1", [key])
    const skus = await q('select id, product_id, status from dpg_catalog.sku where mfr_code = $1', [key])
    expect(await ingest(input)).toMatchObject({ status: 'applied', noop: false })
    expect(await ingest(input)).toMatchObject({ status: 'applied', noop: true, batch_id: null })
    expect(await q('select id, product_id, status from dpg_catalog.sku where mfr_code = $1', [key])).toEqual(skus)
    expect(await m2Rollback(c)).toMatchObject({ state: 'rolled_back' })
    expect(await q('select kind,type48 from dpg_catalog.product where product_key = $1', [key])).toEqual([{ kind: 'item', type48: null }])
  })

  it('corrects a reviewed type and fills a missing name without overwriting a stale base', async () => {
    const part = 'CA647-F-PART'
    const unnamed = 'CA647-F-NAME'
    const initial = [
      { brand: 'TOTO', product: { product_key: part, type48: 'T04.02', kind: 'part' } },
      { brand: 'TOTO', product: { product_key: unnamed, type48: 'T08.04' } },
    ]
    expect(await ingest(pkg({ label: 'ca647-f-fixture', items: initial }))).toMatchObject({ status: 'applied' })
    const items = [
      { brand: 'TOTO', product: { product_key: part, type48: 'T10.13', expected_type48: 'T04.02', kind: 'part', expected_kind: 'part' } },
      { brand: 'TOTO', product: { product_key: unnamed, display_name: 'Lô giấy vệ sinh đôi', expected_display_name: null } },
    ]
    const input = pkg({ label: 'ca647-f-correction', items })
    expect(await ingest(input, true)).toMatchObject({ status: 'validated', would_change: true })
    const state = () => q('select type48, kind, display_name from dpg_catalog.product where product_key in ($1,$2) order by product_key desc', [part, unnamed])
    const before = await state()
    expect(await ingest(input)).toMatchObject({ status: 'applied', noop: false })
    expect(await state()).toEqual([
      { type48: 'T10.13', kind: 'part', display_name: null },
      { type48: 'T08.04', kind: 'item', display_name: 'Lô giấy vệ sinh đôi' },
    ])
    expect(await ingest(input)).toMatchObject({ status: 'applied', noop: true, batch_id: null })
    const stale = pkg({ ...input, label: 'ca647-f-unreviewed-title', items: [{ ...items[1], product: { ...items[1].product, display_name: 'Tên chưa đối chiếu' } }] })
    expect(await ingest(stale)).toMatchObject({ status: 'rejected', rejected: [{ reason: 'PRODUCT_NAME_STALE_BASE' }] })
    expect(await m2Rollback(c)).toMatchObject({ state: 'rolled_back' })
    expect(await state()).toEqual(before)
    await q("update dpg_catalog.product set official_title = 'Tên nguồn hiện tại' where product_key = $1", [unnamed])
    expect(await ingest(input)).toMatchObject({ status: 'rejected', rejected: [{ reason: 'PRODUCT_NAME_STALE_BASE' }] })
    expect((await state())[0]).toEqual(before[0])
  })

  it('refuses ambiguity with the reason and the row, and the whole package is rolled back (a valid sibling is not kept)', async () => {
    const before = await counts()
    const good = inaxItem({ product: { product_key: 'AC-1000VN', official_title: 'Bồn cầu AC-1000VN', type48: 'T04.01' }, sku: { mfr_code: 'AC-1000VN' } })
    const steal = item({ product: { product_key: 'MS999', official_title: 'Bàn cầu khác MS999', type48: 'T04.01' }, sku: { mfr_code: 'MS999' }, codes: [{ raw_code: 'MS885DW25#XW', role: 'primary' }] })
    expect(await ingest(pkg({ label: 'steal-code', items: [good, steal] }))).toMatchObject({ status: 'rejected', stage: 'items', rejected: [{ seq: 1, reason: 'CODE_BELONGS_TO_OTHER_SKU', part: 'code' }] })
    const move = item({ product: { product_key: 'OTHER-CARD', official_title: 'Thẻ khác OTHER-CARD', type48: 'T04.01' } })
    expect(await ingest(pkg({ label: 'move-sku', items: [move] }))).toMatchObject({ status: 'rejected', rejected: [{ seq: 0, reason: 'SKU_MOVES_PRODUCT' }] })
    const clash = [inaxItem({ sku: { mfr_code: 'AC-2000VN', option_label: 'A' } }), inaxItem({ sku: { mfr_code: 'AC-2000VN', option_label: 'B' } })]
    expect(await ingest(pkg({ label: 'dup-key', items: clash }))).toMatchObject({ status: 'rejected', rejected: expect.arrayContaining([expect.objectContaining({ reason: 'DUPLICATE_KEY_WITH_DIFFERENT_PAYLOAD' })]) })
    const badType = item({ product: { product_key: 'BADTYPE', official_title: 'Thẻ sai loại BADTYPE', type48: 'T99' }, sku: { mfr_code: 'BADTYPE' } })
    expect(await ingest(pkg({ label: 'bad-type', items: [badType] }))).toMatchObject({ status: 'rejected', stage: 'constraint', rejected: [{ reason: 'CONSTRAINT_VIOLATION', constraint: 'product_type48_check' }] })
    expect(await counts()).toEqual(before) // nothing leaked from any refused package
  })

  it('only fills an empty exact option label and leaves a different existing label intact', async () => {
    const key = 'CA647-LABEL-FIXTURE'
    await ingest(pkg({ label: 'ca647-label-fixture', items: [{
      brand: 'INAX', product: { product_key: key, official_title: 'Vòi chậu' },
      sku: { mfr_code: key },
    }] }))
    const item = { brand: 'INAX', product: { product_key: key },
      sku: { mfr_code: key, option_label: 'Chrome', expected_option_label: null } }
    const input = pkg({ label: 'ca647-option-label-fill', items: [item] })
    expect(await ingest(input)).toMatchObject({ status: 'applied', noop: false })
    expect(await ingest(input)).toMatchObject({ status: 'applied', noop: true, batch_id: null })
    expect(await ingest(pkg({ ...input, items: [{ ...item, sku: { ...item.sku, option_label: 'Đen mờ' } }] })))
      .toMatchObject({ status: 'rejected', rejected: [{ reason: 'SKU_LABEL_STALE_BASE' }] })
    expect(await ingest(pkg({ ...input, items: [{ ...item, sku: { ...item.sku, mfr_code: 'MISSING' } }] })))
      .toMatchObject({ status: 'rejected', rejected: [{ reason: 'SKU_LABEL_TARGET_MISSING' }] })
    expect((await q('select option_label from dpg_catalog.sku where mfr_code = $1', [key]))[0].option_label).toBe('Chrome')
  })

  it('links separate configuration SKUs only through their exact public legacy identities', async () => {
    const fixture = [{ code: 'CA-CFG-A', id: 929001 }, { code: 'CA-CFG-B', id: 929002 }]
    const slug = (value) => value.toLowerCase()
    const items = fixture.map(({ code, id }) => inaxItem({
      product: { product_key: code, type48: 'T04.01', official_title: `Vòi chậu ${code}` },
      sku: { mfr_code: code },
      legacy: [{ legacy_product_id: id, legacy_slug: slug(code), match: 'exact', rule: 'Configuration fixture' }],
    }))
    const photos = { kind: 'media_meta', label: 'cfg-photos', version: 'v1', rows: fixture.map(({ code }) => ({
      key: { brand: 'INAX', mfr_code: code },
      payload: { url: `https://dpg-products.b-cdn.net/${slug(code)}.jpg`, source: 'dpg_cdn', rights: 'dpg_existing', role: 'photo', status: 'selected' },
    })) }
    expect(await ingest(pkg({ label: 'ca-config-fixture', items, patches: [photos] }))).toMatchObject({ status: 'applied' })
    const relation = { kind: 'relation', label: 'cfg-link', version: 'v1', rows: [{
      key: { brand: 'INAX', from_code: 'CA-CFG-B', to_code: 'CA-CFG-A' },
      payload: { evidence: {
        origin: 'dpg-derived', source_sha256: SHA('c'),
        from_legacy_id: 929002, from_legacy_slug: 'ca-cfg-b', to_legacy_id: 929001, to_legacy_slug: 'ca-cfg-a',
      } },
    }] }
    const input = pkg({ label: 'ca-config-evidence', items: undefined, patches: [relation] })
    expect(await ingest(input)).toMatchObject({ status: 'rejected', rejected: [{ reason: 'KEY_NOT_RESOLVED' }] })
    const status_changes = fixture.map(({ code }) => ({ brand: 'INAX', mfr_code: code, to: 'active', reason: 'Both exact configuration options were reviewed' }))
    expect(await ingest(pkg({ label: 'ca-config-activate', items: undefined, status_changes }))).toMatchObject({ status: 'applied' })
    expect(await ingest(input, true)).toMatchObject({ status: 'validated', would_change: true })
    expect(await n('relation')).toBe(0)
    const before = await q("select * from dpg_catalog.public_option where mfr_code in ('CA-CFG-A','CA-CFG-B') order by sku_id")
    expect(await ingest(input)).toMatchObject({ status: 'applied', noop: false, stages: [{ inserted: 1, updated: 0 }] })
    expect(await ingest(input)).toMatchObject({ status: 'applied', noop: true, batch_id: null })
    expect(await q("select * from dpg_catalog.public_option where mfr_code in ('CA-CFG-A','CA-CFG-B') order by sku_id")).toEqual(before)
    const changed = structuredClone(relation)
    changed.rows[0].payload.evidence.source_sha256 = SHA('d')
    expect(await ingest({ ...input, patches: [changed] })).toMatchObject({ status: 'rejected', rejected: [{ reason: 'RELATION_EVIDENCE_STALE' }] })
    expect(await m2Rollback(c)).toMatchObject({ state: 'rolled_back', tables: { relation: { removed: 1 } } })
    expect(await n('relation')).toBe(0)
    expect(await m2Rollback(c)).toMatchObject({ state: 'rolled_back', tables: { sku: { restored: 2 } } })
    expect(await m2Rollback(c)).toMatchObject({ state: 'rolled_back', tables: { sku: { removed: 2 }, media: { removed: 2 } } })
  })

  it('writes the typed values, content and media of the new item in the SAME transaction, then reads them back', async () => {
    const def = { kind: 'attribute_def', label: 'dict', version: 'v1', rows: [{ key: { key: 'finish_note' }, payload: { label_vi: 'Ghi chú hoàn thiện', scope: 'sku', value_type: 'text' } }] }
    const app = { kind: 'attribute_applicability', label: 'app', version: 'v1', rows: [{ key: { type48: 'T04.01', attribute_key: 'finish_note' }, payload: { requirement: 'optional' } }] }
    const val = { kind: 'attribute_value', label: 'vals', version: 'v1', rows: [{ key: { brand: 'TOTO', mfr_code: 'MS885DW25#XW', attribute_key: 'finish_note', source: 'official_page' }, payload: { state: 'known', value_text: 'Men sứ trắng', evidence: { url: 'https://vn.toto.com/products/ms885dw25/' } } }] }
    const media = { kind: 'media_meta', label: 'media', version: 'v1', rows: [{ key: { brand: 'TOTO', mfr_code: 'MS885DW25#XW' }, payload: {
      url: 'https://vn.toto.com/img/ms885dw25-xw.png', source: 'manufacturer_site', rights: 'manufacturer_authorized', role: 'photo', status: 'selected', kind: 'listing_derivative', hero_grade: 'A',
      sha256: SHA('c'), width: 960, height: 1200, bytes: 200000, has_alpha: true, aspect: '4:5', storage_ref: `bunny:dpg-media-staging:public/catalogue/v1/cc/${SHA('c')}.webp`, verified: true } }] }
    withPatches = pkg({ label: 'item-with-patches', items: [item({ sku: { mfr_code: 'MS885DW25#XW' } })], patches: [def, app, val, media] })
    const check = await ingest(withPatches, true)
    expect(check).toMatchObject({ status: 'validated', would_change: true })
    expect(await n('attribute_value')).toBe(0)
    const applied = await ingest(withPatches)
    expect(applied).toMatchObject({ status: 'applied' })
    expect(applied.stages.map((s) => s.stage)).toEqual(['items', 'patch:1', 'patch:2', 'patch:3', 'patch:4'])
    expect((await q(`select count(distinct batch_id)::int as n from dpg_catalog.change_log where batch_id >= (select max(id) from dpg_catalog.import_batch where label like 'm2:ingest:item-with-patches')`))[0].n).toBe(1) // one batch for the whole package
    const read = await m2ItemRead(c, payload({ schema: READ_SCHEMA, items: [{ brand: 'TOTO', code: 'ms885dw25 #xw' }, { brand: 'TOTO', code: 'NOPE' }, { brand: 'INAX', code: 'AC-969VN' }] }))
    expect(read).toMatchObject({ requested: 3, found: 2 })
    expect(read.items[0]).toMatchObject({ found: true, attributes: { known: 1 }, identity: { mfr_code: 'MS885DW25#XW', status: 'held', type48: 'T04.01', product_key: 'MS885DW25' } })
    expect(read.items[0].media).toEqual([expect.objectContaining({ source: 'manufacturer_site', rights: 'manufacturer_authorized', verified: true, delivery: 'cdn_zone' })])
    expect(read.items[0].eligibility).toMatchObject({ data_ready: false, can_list: false }) // held: not listable, not visible
    expect(read.items[1]).toEqual({ seq: 2, found: false, identity: null, legacy: null, attributes: null, content: null, media: null, price: null, voucher: null, eligibility: null, readiness: null })
  })

  it('a refused patch inside the package keeps nothing, items included', async () => {
    const before = await counts()
    const bad = { kind: 'attribute_value', label: 'bad-vals', version: 'v1', rows: [{ key: { brand: 'TOTO', mfr_code: 'NO-SUCH', attribute_key: 'finish_note', source: 'official_page' }, payload: { state: 'known', value_text: 'x' } }] }
    const r = await ingest(pkg({ label: 'refused-patch', items: [inaxItem({ product: { product_key: 'AC-3000VN', official_title: 'Bồn cầu AC-3000VN', type48: 'T04.01' }, sku: { mfr_code: 'AC-3000VN' } })], patches: [bad] }))
    expect(r).toMatchObject({ status: 'rejected', stage: 'patch:1', kind: 'attribute_value', rejected: [{ seq: 0, reason: 'KEY_NOT_RESOLVED' }] })
    expect(await counts()).toEqual(before)
  })

  it('rollback undoes the latest package exactly (items, values, media) and the same package can be applied again', async () => {
    const before = await counts()
    const r = await m2Rollback(c)
    expect(r).toMatchObject({ state: 'rolled_back' })
    expect(await n('attribute_value')).toBe(0)
    expect(await n('media')).toBe(0)
    expect((await q(`select status from dpg_catalog.patch where label like 'item-with-patches:%' order by id`)).map((x) => x.status)).toEqual(['rolled_back', 'rolled_back', 'rolled_back', 'rolled_back'])
    expect((await counts()).sku).toBe(before.sku)
    const again = await ingest(withPatches) // the undone patches are reopened, not duplicated
    expect(again).toMatchObject({ status: 'applied', noop: false })
    expect(await n('attribute_value')).toBe(1)
    expect(await n('media')).toBe(1)
    expect(await ingest(withPatches)).toMatchObject({ status: 'applied', noop: true })
  })

  describe('public read contract (plan test-ca-m2-public-read): an image is a delivery decision', () => {
    const SHA_D = SHA('d')
    const photo = (sku, url, over = {}) => q(`insert into dpg_catalog.media (sku_id, url, source, rights, role, status, kind, ${over.cols ?? 'storage_ref'}) values ($1, $2, $3, 'manufacturer_authorized', 'photo', 'selected', 'photo', $4)`, [sku, url, over.source ?? 'manufacturer_site', over.ref ?? null])
    const view = async (code) => (await q(`select * from dpg_catalog.public_option where mfr_code = $1`, [code]))[0]
    beforeAll(async () => {
      // four active, priced, listable options: each differs only in how its picture is held
      for (const [i, code] of ['RC-ARCH', 'RC-HOTLINK', 'RC-CDN', 'RC-UNVERIFIED', 'RC-LIVE'].entries()) {
        await ingest(pkg({ label: `rc-${i}`, items: [inaxItem({ product: { product_key: `RC-CARD-${i}`, official_title: `Thẻ đọc ${code}`, type48: 'T04.01' }, sku: { mfr_code: code } })] }))
      }
      await q(`update dpg_catalog.sku set status = 'active', dimensions = '1 x 1' where mfr_code like 'RC-%'`)
      await q(`insert into dpg_catalog.price (sku_id, source, legacy_product_id, price, basis) select id, 'dpg_manual', 1, 1000000 + id, 'exact' from dpg_catalog.sku where mfr_code like 'RC-%'`)
      const id = async (code) => (await q(`select id from dpg_catalog.sku where mfr_code = $1`, [code]))[0].id
      await photo(await id('RC-ARCH'), 'archive://dongphugia-governance-archive@abcdef/x.webp', { ref: 'archive:repo@abc:x.webp' })
      await photo(await id('RC-HOTLINK'), 'https://vn.toto.com/img/x.png')
      await q(`insert into dpg_catalog.media (sku_id, url, source, rights, role, status, kind, hero_grade, sha256, width, height, bytes, has_alpha, aspect, storage_ref, verified) values ($1, 'archive://r@c/y.webp', 'manufacturer_site', 'manufacturer_authorized', 'photo', 'selected', 'listing_derivative', 'A', $2, 960, 1200, 1000, true, '4:5', $3, true)`, [await id('RC-CDN'), SHA_D, `bunny:dpg-media-staging:public/catalogue/v1/dd/${SHA_D}.webp`])
      await q(`insert into dpg_catalog.media (sku_id, url, source, rights, role, status, kind, hero_grade, sha256, width, height, bytes, has_alpha, aspect, storage_ref, verified) values ($1, 'archive://r@c/z.webp', 'manufacturer_site', 'manufacturer_authorized', 'photo', 'selected', 'listing_derivative', 'A', $2, 960, 1200, 1000, true, '4:5', $3, false)`, [await id('RC-UNVERIFIED'), SHA('e'), `bunny:dpg-media-staging:public/catalogue/v1/ee/${SHA('e')}.webp`])
      await photo(await id('RC-LIVE'), 'https://dpg-products.b-cdn.net/products/x.jpg', { source: 'dpg_cdn' })
    })
    it('returns only deliverable images: verified zone object as its CDN URL, live DPG CDN as it is; never an archive reference or a third-party hotlink', async () => {
      expect(await view('RC-CDN')).toMatchObject({ image_url: `https://dpg-media-staging.b-cdn.net/public/catalogue/v1/dd/${SHA_D}.webp`, image_state: 'delivered' })
      expect(await view('RC-LIVE')).toMatchObject({ image_url: 'https://dpg-products.b-cdn.net/products/x.jpg', image_state: 'live_cdn' })
      for (const code of ['RC-ARCH', 'RC-HOTLINK', 'RC-UNVERIFIED']) expect(await view(code)).toMatchObject({ image_url: null, image_state: 'missing' })
      const urls = (await q(`select image_url from dpg_catalog.public_option where image_url is not null`)).map((r) => r.image_url)
      expect(urls.every((u) => /^https:\/\/(dpg-media-staging|dpg-products)\.b-cdn\.net\//.test(u))).toBe(true)
    })
    it('the Card image is the image of a real listable option of that Card, with the same state', async () => {
      const cards = await q(`select c.product_key, c.image_url, c.image_state, c.image_sku_id, o.image_url as o_url, o.image_state as o_state from dpg_catalog.public_card c left join dpg_catalog.public_option o on o.sku_id = c.image_sku_id and o.product_id = c.product_id where c.product_key like 'RC-CARD-%'`)
      expect(cards).toHaveLength(5)
      for (const x of cards) { expect(x.image_url).toBe(x.o_url); expect(x.image_state).toBe(x.image_sku_id === null ? 'missing' : x.o_state) } // a Card without a deliverable image says so; otherwise its image is its option's
      expect(cards.filter((x) => x.image_state === 'missing').map((x) => x.product_key).sort()).toEqual(['RC-CARD-0', 'RC-CARD-1', 'RC-CARD-3'])
      expect(cards.filter((x) => x.image_state !== 'missing').map((x) => x.image_state).sort()).toEqual(['delivered', 'live_cdn'])
    })
    it('a held or blocked item never appears in either view', async () => {
      const before = (await q(`select count(*)::int as n from dpg_catalog.public_option`))[0].n
      await q(`update dpg_catalog.sku set status = 'held' where mfr_code = 'RC-CDN'`)
      expect((await q(`select count(*)::int as n from dpg_catalog.public_option`))[0].n).toBe(before - 1)
      expect(await q(`select 1 from dpg_catalog.public_card where product_key = 'RC-CARD-2'`)).toEqual([])
      expect(await q(`select 1 from dpg_catalog.public_option where mfr_code in ('MS885DW25#XW', 'AC-969VN')`)).toEqual([]) // created by the ingest: held
    })
  })

  describe('R2: DPG-only items, held -> active by objective readiness, old-to-new mapping, reused DPG assets, regroup, aliases', () => {
    const CDN = 'https://dpg-products.b-cdn.net/migrated/toto'
    const media = (code, rows, label = 'media') => ({ kind: 'media_meta', label, version: 'v1', rows: rows.map((payload) => ({ key: { brand: 'TOTO', mfr_code: code }, payload })) })
    const photo = (code, url = `${CDN}/${code.toLowerCase()}.jpg`) => media(code, [{ url, source: 'dpg_cdn', rights: 'dpg_existing', role: 'photo', status: 'selected' }], `img-${code.toLowerCase()}`)
    const doc = (code) => media(code, [{ url: `${CDN}/${code.toLowerCase()}-spec.pdf`, source: 'dpg_cdn', rights: 'dpg_existing', role: 'technical', status: 'candidate' }], `doc-${code.toLowerCase()}`)
    const price = (code, id, amount) => ({ kind: 'voucher', label: `price-${code.toLowerCase()}`, version: 'v1', rows: [{ key: { brand: 'TOTO', mfr_code: code }, payload: { legacy_product_id: id, price: { source: 'dpg_manual', price: amount, list_price: amount, as_of: '2026-12-03T00:00:00Z', basis: 'exact' } } }] })
    const activate = (code, to = 'active', reason = 'readiness rules pass') => ({ brand: 'TOTO', mfr_code: code, to, reason })
    const opt = async (code) => (await q(`select * from dpg_catalog.public_option where mfr_code = $1`, [code]))[0]
    const state = async () => ({ ...(await counts()), legacy_link: await n('legacy_link'), media: await n('media'), attribute_value: await n('attribute_value'), price: await n('price') })
    const reasonsOf = (r) => (r.rejected ?? []).map((x) => x.reason).sort()
    let base
    beforeAll(async () => { base = await state() })

    it('a DPG-only item is created with its legacy provenance, aliases, reused DPG image and document and an existing price path; it stays HELD (nothing activates by itself)', async () => {
      const P = pkg({ label: 'r2-dpg-only-1', items: [dpgItem()], patches: [photo('DP-ONLY-001'), doc('DP-ONLY-001'), price('DP-ONLY-001', 910001, 4500000)] })
      expect(await ingest(P, true)).toMatchObject({ status: 'validated', would_change: true })
      expect(await state()).toEqual(base)
      const r = await ingest(P)
      expect(r).toMatchObject({ status: 'applied', noop: false })
      expect(r.stages[0].parts.map((x) => x.table)).toEqual(['source_document', 'product', 'sku', 'legacy_link', 'code'])
      expect((await q(`select authority, kind from dpg_catalog.source_document where url like 'https://www.dongphugia.vn/%'`))).toEqual([{ authority: 'dpg_legacy', kind: 'legacy_export' }])
      expect((await q(`select code_key, role from dpg_catalog.code where brand = 'TOTO' and code_key like 'DP%' order by code_key`))).toEqual([{ code_key: 'DP-ONLY-001', role: 'primary' }, { code_key: 'DPONLY001-OLD', role: 'legacy_dpg' }]) // identity code added as primary, legacy alias kept
      expect((await q(`select status from dpg_catalog.sku where mfr_code = 'DP-ONLY-001'`))[0].status).toBe('held')
      expect(await opt('DP-ONLY-001')).toBeUndefined()
      // read by code, by alias, by old slug, by old id: one exact option, with the mapping, the readiness verdict and the document link
      const read = await m2ItemRead(c, payload({ schema: READ_SCHEMA, items: [{ brand: 'TOTO', code: 'dp-only-001' }, { brand: 'TOTO', code: 'DPONLY001-OLD' }, { legacy_slug: 'bon-cau-dp-only-001' }, { legacy_product_id: 910001, brand: 'TOTO' }, { legacy_slug: 'khong-co' }] }))
      expect(read).toMatchObject({ requested: 5, found: 4 })
      for (const i of [0, 1, 2, 3]) expect(read.items[i]).toMatchObject({ found: true, identity: { mfr_code: 'DP-ONLY-001', status: 'held', source: { authority: 'dpg_legacy', kind: 'legacy_export' } }, legacy: [{ legacy_product_id: 910001, legacy_slug: 'bon-cau-dp-only-001', match: 'exact' }], price: { has_price: true }, readiness: { blockers: [], activatable: true } })
      expect(read.items[0].identity.codes).toHaveLength(2)
      expect(read.items[0].identity.codes).toEqual(expect.arrayContaining([{ raw_code: 'DP-ONLY-001', role: 'primary' }, { raw_code: 'DPONLY001-OLD', role: 'legacy_dpg' }]))
      expect(read.items[0].media).toEqual(expect.arrayContaining([expect.objectContaining({ role: 'technical', rights: 'dpg_existing', url: `${CDN}/dp-only-001-spec.pdf` }), expect.objectContaining({ role: 'photo', delivery: 'external' })]))
      expect(read.items[4]).toMatchObject({ found: false, readiness: null })
    })

    it('activation is judged by the objective rules AFTER the package writes; one unmet rule refuses the whole package with its name and keeps nothing', async () => {
      const before = await state()
      const bare = (code, id, over = {}) => dpgItem({ product: { product_key: code, official_title: `Bồn cầu ${code}`, type48: 'T04.01' }, sku: { mfr_code: code }, codes: undefined, legacy: [{ legacy_product_id: id, legacy_slug: code.toLowerCase(), match: 'exact', rule: 'DPG legacy row' }], ...over })
      const run = (label, item, patches, code) => ingest(pkg({ label, items: [item], patches, status_changes: [activate(code)] }))
      expect(reasonsOf(await run('r2-no-image', bare('DP-NOIMG', 910002), [], 'DP-NOIMG'))).toEqual(['NOT_READY:NO_DELIVERABLE_IMAGE', 'NOT_READY:NO_MEDIA'])
      expect(reasonsOf(await run('r2-hotlink', bare('DP-HOTLINK', 910003), [media('DP-HOTLINK', [{ url: 'https://vn.toto.com/img/x.png', source: 'manufacturer_site', rights: 'manufacturer_authorized', role: 'photo', status: 'selected' }], 'hot-1')], 'DP-HOTLINK'))).toEqual(['NOT_READY:NO_DELIVERABLE_IMAGE'])
      expect(reasonsOf(await run('r2-review-link', bare('DP-REVIEW', 910005, { legacy: [{ legacy_product_id: 910005, legacy_slug: 'dp-review', match: 'review', rule: 'same code, different name' }] }), [photo('DP-REVIEW')], 'DP-REVIEW'))).toEqual(['NOT_READY:LEGACY_LINK_UNRESOLVED'])
      const conflict = { kind: 'attribute_value', label: 'conflict-1', version: 'v1', rows: [{ key: { brand: 'TOTO', mfr_code: 'DP-CONFLICT', attribute_key: 'finish_note', source: 'official_page' }, payload: { state: 'conflict' } }] }
      expect(reasonsOf(await run('r2-conflict', bare('DP-CONFLICT', 910006), [photo('DP-CONFLICT'), conflict], 'DP-CONFLICT'))).toEqual(['NOT_READY:ATTRIBUTE_CONFLICT'])
      expect(reasonsOf(await run('r2-no-source', bare('DP-NOSRC', 910007, { source: undefined }), [photo('DP-NOSRC')], 'DP-NOSRC'))).toEqual(['NOT_READY:NO_EVIDENCE_SOURCE'])
      expect(reasonsOf(await ingest(pkg({ label: 'r2-unknown', items: undefined, status_changes: [activate('NO-SUCH-CODE')] })))).toEqual(['KEY_NOT_RESOLVED'])
      expect(await ingest(pkg({ label: 'r2-no-image', items: [bare('DP-NOIMG', 910002)], status_changes: [activate('DP-NOIMG')] }))).toMatchObject({ status: 'rejected', stage: 'status' })
      expect(await state()).toEqual(before) // not even the valid item rows of a refused package are kept
    })

    it('R3 (D07 correction): optional specs, dimensions and essentials never block activation or listing; a minimum-ready option (DPG-only, TOTO, INAX) is eligible; every identity, media and commerce gate still refuses', async () => {
      const before = await state()
      const img = (brand, code) => ({ kind: 'media_meta', label: `img-${code.toLowerCase()}`, version: 'v1', rows: [{ key: { brand, mfr_code: code }, payload: { url: `${CDN}/${code.toLowerCase()}.jpg`, source: 'dpg_cdn', rights: 'dpg_existing', role: 'photo', status: 'selected' } }] })
      const mfrSource = (brand, slug, ch) => ({ kind: 'product_page', authority: 'manufacturer', url: brand === 'TOTO' ? `https://vn.toto.com/products/${slug}/` : `https://www.inax.com.vn/vi/products/toilet/${slug}/`, captured_on: '2026-12-03', content_sha256: SHA(ch) })
      const dpgMin = dpgItem({ product: { product_key: 'ZZ-MIN-D', official_title: 'Bồn cầu ZZ-MIN-D', type48: 'T04.01' }, sku: { mfr_code: 'ZZ-MIN-D' }, source: { ...dpgItem().source, url: 'https://www.dongphugia.vn/bon-cau-zz-min-d', content_sha256: SHA('c') }, codes: undefined, legacy: [{ legacy_product_id: 910020, legacy_slug: 'bon-cau-zz-min-d', match: 'exact', rule: 'DPG legacy row' }] })
      const totoMin = item({ product: { product_key: 'ZZ-MIN-T', official_title: 'Bàn cầu ZZ-MIN-T', type48: 'T04.01' }, sku: { mfr_code: 'ZZ-MIN-T' }, source: mfrSource('TOTO', 'zz-min-t', 'd'), codes: undefined })
      const inaxMin = inaxItem({ product: { product_key: 'ZZ-MIN-I', official_title: 'Bồn cầu ZZ-MIN-I', type48: 'T04.01' }, sku: { mfr_code: 'ZZ-MIN-I' }, source: mfrSource('INAX', 'zz-min-i', 'e') })
      const status = [activate('ZZ-MIN-D'), activate('ZZ-MIN-T'), { brand: 'INAX', mfr_code: 'ZZ-MIN-I', to: 'active', reason: 'readiness rules pass' }]
      const P = pkg({ label: 'r3-minimum-ready', items: [dpgMin, totoMin, inaxMin], patches: [img('TOTO', 'ZZ-MIN-D'), img('TOTO', 'ZZ-MIN-T'), img('INAX', 'ZZ-MIN-I')], status_changes: status })
      expect(await ingest(P, true)).toMatchObject({ status: 'validated', would_change: true, stages: expect.arrayContaining([expect.objectContaining({ stage: 'status', activated: 3 })]) })
      expect(await state()).toEqual(before)
      const r = await ingest(P)
      expect(r).toMatchObject({ status: 'applied', noop: false })
      // none of the three has a single optional fact: the verdict is the same on every surface (same exact option)
      const rd = await q(`select mfr_code, specs_any, data_ready from dpg_catalog.sku_readiness where mfr_code like 'ZZ-MIN-%' order by mfr_code`)
      expect(rd).toEqual([{ mfr_code: 'ZZ-MIN-D', specs_any: false, data_ready: true }, { mfr_code: 'ZZ-MIN-I', specs_any: false, data_ready: true }, { mfr_code: 'ZZ-MIN-T', specs_any: false, data_ready: true }])
      for (const code of ['ZZ-MIN-D', 'ZZ-MIN-T', 'ZZ-MIN-I']) {
        const o = await opt(code)
        expect(o).toMatchObject({ image_state: 'live_cdn', image_url: `${CDN}/${code.toLowerCase()}.jpg`, priced: false, can_buy: false, can_quote: true }) // quote-only: no price is never "price 0", never buyable
        const card = (await q(`select option_count, image_sku_id::text as image_sku_id from dpg_catalog.public_card where product_key = $1`, [code]))
        expect(card).toEqual([{ option_count: 1, image_sku_id: String(o.sku_id) }]) // the Card and its option are the same exact option
        expect((await q(`select sku_id::text as id from dpg_catalog.public_code_lookup where mfr_code = $1`, [code])).map((x) => x.id)).toEqual([String(o.sku_id)])
      }
      const read = await m2ItemRead(c, payload({ schema: READ_SCHEMA, items: [{ brand: 'TOTO', code: 'ZZ-MIN-T' }, { brand: 'INAX', code: 'ZZ-MIN-I' }, { legacy_slug: 'bon-cau-zz-min-d' }] }))
      for (const it of read.items) expect(it).toMatchObject({ found: true, identity: { status: 'active' }, eligibility: { data_ready: true, can_list: true, can_quote: true }, readiness: { blockers: [], activatable: false } })
      // an option that is not active is never listed, optional facts or not: nothing here activates by itself
      expect(await ingest(pkg({ label: 'r3-hold', items: undefined, status_changes: [activate('ZZ-MIN-T', 'held', 'identity check')] }))).toMatchObject({ status: 'applied' })
      expect(await opt('ZZ-MIN-T')).toBeUndefined()
      expect(await m2Rollback(c)).toMatchObject({ state: 'rolled_back' })
      expect(await opt('ZZ-MIN-T')).toMatchObject({ can_quote: true })
      // the correction removed only the two optional signals: image, name, type, lifecycle, identity and the evidence gates still refuse, and a refusal keeps nothing
      const bad = (label, it, patches, code) => ingest(pkg({ label, items: [it], patches, status_changes: [activate(code)] }))
      const noImg = dpgItem({ product: { product_key: 'ZZ-MIN-X', official_title: 'Bồn cầu ZZ-MIN-X', type48: 'T04.01' }, sku: { mfr_code: 'ZZ-MIN-X' }, source: { ...dpgItem().source, url: 'https://www.dongphugia.vn/bon-cau-zz-min-x', content_sha256: SHA('f') }, codes: undefined, legacy: [{ legacy_product_id: 910021, legacy_slug: 'zz-min-x', match: 'exact', rule: 'DPG legacy row' }] })
      expect(reasonsOf(await bad('r3-no-image', noImg, [], 'ZZ-MIN-X'))).toEqual(['NOT_READY:NO_DELIVERABLE_IMAGE', 'NOT_READY:NO_MEDIA'])
      expect(reasonsOf(await bad('r3-no-source', { ...noImg, source: undefined }, [img('TOTO', 'ZZ-MIN-X')], 'ZZ-MIN-X'))).toEqual(['NOT_READY:NO_EVIDENCE_SOURCE'])
      expect(reasonsOf(await bad('r3-no-type', { ...noImg, product: { product_key: 'ZZ-MIN-X', official_title: 'Bồn cầu ZZ-MIN-X' } }, [img('TOTO', 'ZZ-MIN-X')], 'ZZ-MIN-X'))).toEqual(['NOT_READY:TYPE48_MISSING'])
      const dataOnly = (st) => Object.fromEntries(Object.entries(st).filter(([k]) => k !== 'batch' && k !== 'patch'))
      const data = async () => dataOnly(await state()) // the audit rows (batch, patch) of a rolled-back package stay by design; the DATA tables must return exactly
      expect(await data()).toEqual({ source: before.source + 3, product: before.product + 3, sku: before.sku + 3, code: before.code + 3, legacy_link: before.legacy_link + 1, media: before.media + 3, attribute_value: before.attribute_value, price: before.price }) // exactly the three accepted options; the three refusals kept nothing
      expect(await m2Rollback(c)).toMatchObject({ state: 'rolled_back' }) // the whole minimum-ready package: back to the baseline
      expect(await data()).toEqual(dataOnly(before))
    })

    it('held -> active: a dry run keeps nothing; the apply lists the option (quote or priced) with a live DPG image; replay is a no-op; the activation is one reversible batch', async () => {
      const A = pkg({ label: 'r2-activate-1', items: undefined, status_changes: [activate('DP-ONLY-001')] })
      expect(await ingest(A, true)).toMatchObject({ status: 'validated', would_change: true, stages: [{ stage: 'status', changed: 1, activated: 1 }] })
      expect((await q(`select status from dpg_catalog.sku where mfr_code = 'DP-ONLY-001'`))[0].status).toBe('held')
      const r = await ingest(A)
      expect(r).toMatchObject({ status: 'applied', noop: false })
      expect(await opt('DP-ONLY-001')).toMatchObject({ image_state: 'live_cdn', image_url: `${CDN}/dp-only-001.jpg`, priced: true, can_buy: true, can_quote: true, name: 'Bồn cầu DP-ONLY-001' })
      expect((await q(`select count(*)::int as n from dpg_catalog.public_card where product_key = 'DP-ONLY-001'`))[0].n).toBe(1)
      expect(await ingest(A)).toMatchObject({ status: 'applied', noop: true })
      const log = await q(`select table_name, op, before->>'status' as was from dpg_catalog.change_log where batch_id = $1`, [r.batch_id])
      expect(log).toEqual([{ table_name: 'sku', op: 'update', was: 'held' }])
      const read = await m2ItemRead(c, payload({ schema: READ_SCHEMA, items: [{ brand: 'TOTO', code: 'DP-ONLY-001' }] }))
      expect(read.items[0]).toMatchObject({ identity: { status: 'active' }, eligibility: { data_ready: true, can_list: true, can_quote: true }, readiness: { blockers: [], activatable: false } })
    })

    it('M5 T10 parts activate only with exact SKU media, source, resolved legacy identity and no conflicts; priced and quote-only stay aligned', async () => {
      await loadT10PartEligibilitySchema(c)
      const rollbackM5Batches = async () => {
        for (let i = 0; i < 10; i += 1) {
          const latest = (await q(`select label from dpg_catalog.import_batch where state = 'applied' and label like 'm2:ingest:m5-%' order by id desc limit 1`))[0]?.label
          if (!latest) break
          await m2Rollback(c)
        }
      }
      try {
        const part = (code, { type48 = 'T10.01', lifecycle = 'current', source = true, legacy = 'exact', legacyId = 920100 } = {}) => item({
          source: source ? { ...item().source, url: `https://vn.toto.com/products/${code.toLowerCase()}/`, content_sha256: createHash('sha256').update(code).digest('hex') } : undefined,
          product: { product_key: code, official_title: `Phụ kiện ${code}`, display_name: `Phụ kiện ${code}`, type48, kind: 'part', lifecycle },
          sku: { mfr_code: code }, codes: undefined,
          legacy: legacy === 'none' ? undefined : [{ legacy_product_id: legacyId, legacy_slug: code.toLowerCase(), match: legacy, rule: 'T10 identity fixture' }],
        })
        const photo = (code) => ({ kind: 'media_meta', label: `m5-image-${code.toLowerCase()}`, version: 'v1', rows: [{ key: { brand: 'TOTO', mfr_code: code }, payload: { url: `https://dpg-products.b-cdn.net/m5/${code.toLowerCase()}.jpg`, source: 'dpg_cdn', rights: 'dpg_existing', role: 'photo', status: 'selected' } }] })
        const activate = (code) => ({ brand: 'TOTO', mfr_code: code, to: 'active', reason: 'M5 T10 deterministic readiness passed' })
        const priced = 'ZZ-T10-PRICE', quote = 'ZZ-T10-QUOTE'
        const pricedPatch = { kind: 'voucher', label: 'm5-price-t10-priced', version: 'v1', rows: [{ key: { brand: 'TOTO', mfr_code: priced }, payload: { legacy_product_id: 920101, price: { source: 'dpg_manual', price: 125000, list_price: 125000, as_of: '2026-12-03T00:00:00Z', basis: 'exact' } } }] }
        const good = await ingest(pkg({ label: 'm5-t10-positive', items: [part(priced, { legacyId: 920101 }), part(quote, { type48: 'T10.02', legacyId: 920102 })], patches: [photo(priced), photo(quote), pricedPatch], status_changes: [activate(priced), activate(quote)] }))
        expect(good).toMatchObject({ status: 'applied', noop: false, stages: expect.arrayContaining([expect.objectContaining({ stage: 'status', activated: 2 })]) })
        expect(await opt(priced)).toMatchObject({ priced: true, can_buy: true, can_quote: true, image_state: 'live_cdn' })
        expect(await opt(quote)).toMatchObject({ priced: false, can_buy: false, can_quote: true, image_state: 'live_cdn' })
        expect((await q(`select product_key from dpg_catalog.public_card where product_key in ($1,$2) order by product_key`, [priced, quote])).map((r) => r.product_key)).toEqual([priced, quote])
        expect((await q(`select mfr_code from dpg_catalog.public_code_lookup where mfr_code in ($1,$2) order by mfr_code`, [priced, quote])).map((r) => r.mfr_code)).toEqual([priced, quote])

        const negatives = [
          part('ZZ-T10-PRODUCT-MEDIA', { legacyId: 920110 }),
          part('ZZ-T10-ATTR-CONFLICT', { legacyId: 920111 }),
          part('ZZ-T10-CODE-CONFLICT', { legacyId: 920112 }),
          part('ZZ-T10-WRONG-TYPE', { type48: 'T01', legacyId: 920113 }),
          part('ZZ-T10-ARCHIVED', { lifecycle: 'archived', legacyId: 920114 }),
          part('ZZ-T10-REVIEW-LINK', { legacy: 'review', legacyId: 920115 }),
          part('ZZ-T10-NO-LINK', { legacy: 'none', legacyId: 920116 }),
          part('ZZ-T10-NO-SOURCE', { source: false, legacyId: 920117 }),
          part('ZZ-T10-NO-IMAGE', { legacyId: 920118 }),
        ]
        const codes = negatives.map((x) => x.sku.mfr_code)
        await expect(ingest(pkg({ label: 'm5-t10-negative-fixtures', items: negatives, patches: [photo('ZZ-T10-ATTR-CONFLICT'), photo('ZZ-T10-CODE-CONFLICT'), photo('ZZ-T10-WRONG-TYPE'), photo('ZZ-T10-ARCHIVED'), photo('ZZ-T10-REVIEW-LINK'), photo('ZZ-T10-NO-LINK'), photo('ZZ-T10-NO-SOURCE')] }))).resolves.toMatchObject({ status: 'applied' })
        await q(`insert into dpg_catalog.media (product_id,url,source,rights,role,status)
          select p.id,'https://dpg-products.b-cdn.net/m5/product-only.jpg','dpg_cdn','dpg_existing','photo','selected'
          from dpg_catalog.product p where p.product_key = 'ZZ-T10-PRODUCT-MEDIA'`)
        await q(`insert into dpg_catalog.attribute_def (key,label_vi,scope,value_type) values ('m5_t10_conflict','T10 conflict','sku','text')`)
        await q(`insert into dpg_catalog.attribute_value (sku_id,attribute_key,source,state)
          select id,'m5_t10_conflict','official_page','conflict' from dpg_catalog.sku where mfr_code = 'ZZ-T10-ATTR-CONFLICT'`)
        await q(`insert into dpg_catalog.code_conflict (brand,market,code_key,claimants,state)
          values ('TOTO','VN','ZZ-T10-CODE-CONFLICT','["source-a","source-b"]'::jsonb,'open')`)

        const read = await m2ItemRead(c, payload({ schema: READ_SCHEMA, items: codes.map((code) => ({ brand: 'TOTO', code })) }))
        const expected = {
          'ZZ-T10-PRODUCT-MEDIA': ['NO_DELIVERABLE_IMAGE'],
          'ZZ-T10-ATTR-CONFLICT': ['ATTRIBUTE_CONFLICT'],
          'ZZ-T10-CODE-CONFLICT': ['CODE_CONFLICT'],
          'ZZ-T10-WRONG-TYPE': ['KIND_NOT_LISTABLE'],
          'ZZ-T10-ARCHIVED': ['LIFECYCLE_NOT_CURRENT'],
          'ZZ-T10-REVIEW-LINK': ['LEGACY_LINK_MISSING', 'LEGACY_LINK_UNRESOLVED'],
          'ZZ-T10-NO-LINK': ['LEGACY_LINK_MISSING'],
          'ZZ-T10-NO-SOURCE': ['NO_EVIDENCE_SOURCE'],
          'ZZ-T10-NO-IMAGE': ['NO_MEDIA', 'NO_DELIVERABLE_IMAGE'],
        }
        for (const row of read.items) expect(row.readiness.blockers).toEqual(expected[row.identity.mfr_code])
        for (const code of codes) {
          const rejected = await ingest(pkg({ label: `m5-status-${code.toLowerCase()}`, items: undefined, status_changes: [activate(code)] }))
          expect(rejected).toMatchObject({ status: 'rejected', stage: 'status' })
          expect(rejected.rejected.map((r) => r.reason).sort()).toEqual(expected[code].map((reason) => `NOT_READY:${reason}`).sort())
        }
        expect((await q(`select mfr_code,status from dpg_catalog.sku where mfr_code = any($1::text[]) order by mfr_code`, [codes])).map((r) => r.status)).toEqual(Array(codes.length).fill('held'))
        expect(await q(`select mfr_code from dpg_catalog.public_option where mfr_code = any($1::text[])`, [codes])).toEqual([])

        await q(`delete from dpg_catalog.code_conflict where code_key = 'ZZ-T10-CODE-CONFLICT';
          delete from dpg_catalog.attribute_value where attribute_key = 'm5_t10_conflict';
          delete from dpg_catalog.attribute_def where key = 'm5_t10_conflict';
          delete from dpg_catalog.media where url = 'https://dpg-products.b-cdn.net/m5/product-only.jpg'`)
        await rollbackM5Batches()
        expect(await opt(priced)).toBeUndefined()
        expect(await opt(quote)).toBeUndefined()
      } finally {
        await rollbackM5Batches()
        await restoreReadinessSchemaViews(c)
      }
    })

    it('hold takes an option out of both views and is reversible; archive is final until it is held again; an archived option is never activated directly', async () => {
      const r = await ingest(pkg({ label: 'r2-hold-1', items: undefined, status_changes: [activate('DP-ONLY-001', 'held', 'identity conflict found')] }))
      expect(r).toMatchObject({ status: 'applied', noop: false, stages: [{ stage: 'status', held: 1 }] })
      expect(await opt('DP-ONLY-001')).toBeUndefined()
      expect(await m2Rollback(c)).toMatchObject({ state: 'rolled_back' }) // the hold is undone exactly: the option is active and listed again
      expect(await opt('DP-ONLY-001')).toMatchObject({ image_state: 'live_cdn' })
      expect(await ingest(pkg({ label: 'r2-archive-1', items: undefined, status_changes: [activate('DP-ONLY-001', 'archived', 'confirmed discontinued')] }))).toMatchObject({ status: 'applied' })
      expect(await opt('DP-ONLY-001')).toBeUndefined()
      expect(await ingest(pkg({ label: 'r2-reactivate', items: undefined, status_changes: [activate('DP-ONLY-001')] }))).toMatchObject({ status: 'rejected', rejected: [{ reason: 'STATUS_TRANSITION_NOT_ALLOWED', from: 'archived' }] })
      expect(await m2Rollback(c)).toMatchObject({ state: 'rolled_back' }) // back to active
      expect((await q(`select status from dpg_catalog.sku where mfr_code = 'DP-ONLY-001'`))[0].status).toBe('active')
    })

    it('aliases: an alias resolves to ONE option and moves only from the option the row names; an identity code never moves', async () => {
      const second = dpgItem({ product: { product_key: 'DP-ONLY-002', official_title: 'Bồn cầu DP-ONLY-002', type48: 'T04.01' }, sku: { mfr_code: 'DP-ONLY-002' }, codes: undefined, legacy: [{ legacy_product_id: 910008, legacy_slug: 'bon-cau-dp-only-002', match: 'adapter_rule', rule: 'second legacy row' }] })
      expect(await ingest(pkg({ label: 'r2-second-item', items: [second] }))).toMatchObject({ status: 'applied' })
      const withCodes = (codes) => pkg({ label: `r2-alias-${codes[0].move_from ?? 'none'}`.toLowerCase().replace(/[^a-z0-9-]/g, '-'), items: [{ ...second, codes }] })
      expect(reasonsOf(await ingest(withCodes([{ raw_code: 'DPONLY001-OLD', role: 'legacy_dpg' }])))).toEqual(['CODE_BELONGS_TO_OTHER_SKU'])
      expect(reasonsOf(await ingest(withCodes([{ raw_code: 'DPONLY001-OLD', role: 'legacy_dpg', move_from: 'WRONG-OWNER' }])))).toEqual(['CODE_BELONGS_TO_OTHER_SKU'])
      expect(reasonsOf(await ingest(withCodes([{ raw_code: 'DP-ONLY-001', role: 'system_code', move_from: 'DP-ONLY-001' }])))).toEqual(['CODE_IS_OWNER_IDENTITY'])
      expect(await ingest(withCodes([{ raw_code: 'DPONLY001-OLD', role: 'legacy_dpg', move_from: 'DP-ONLY-001' }]))).toMatchObject({ status: 'applied', noop: false })
      expect((await q(`select s.mfr_code from dpg_catalog.code c join dpg_catalog.sku s on s.id = c.sku_id where c.code_key = 'DPONLY001-OLD'`))[0].mfr_code).toBe('DP-ONLY-002')
      expect(await m2Rollback(c)).toMatchObject({ state: 'rolled_back' })
      expect((await q(`select s.mfr_code from dpg_catalog.code c join dpg_catalog.sku s on s.id = c.sku_id where c.code_key = 'DPONLY001-OLD'`))[0].mfr_code).toBe('DP-ONLY-001')
    })

    it('regroup: an option leaves its Card only when the row names the Card it leaves and why; the id never changes; before-image logged; replay no-op; reversible', async () => {
      const id = async () => (await q(`select id::text as id, product_id::text as pid from dpg_catalog.sku where mfr_code = 'DP-ONLY-002'`))[0]
      const was = await id()
      const to = (regroup) => pkg({ label: `r2-regroup-${regroup ? regroup.from_product_key.toLowerCase() : 'plain'}`, items: [dpgItem({ sku: { mfr_code: 'DP-ONLY-002', ...(regroup ? { regroup } : {}) }, codes: undefined, legacy: undefined })] })
      expect(reasonsOf(await ingest(to(null)))).toEqual(['SKU_MOVES_PRODUCT'])
      expect(reasonsOf(await ingest(to({ from_product_key: 'NOT-THE-CARD', reason: 'same product, two colours' })))).toEqual(['REGROUP_FROM_MISMATCH'])
      const r = await ingest(to({ from_product_key: 'DP-ONLY-002', reason: 'official page shows DP-ONLY-002 as a colour of DP-ONLY-001' }))
      expect(r).toMatchObject({ status: 'applied', noop: false })
      const now = await id()
      expect(now.id).toBe(was.id) // no destructive ID move
      expect(now.pid).not.toBe(was.pid)
      expect((await q(`select product_key from dpg_catalog.product where id = $1`, [now.pid]))[0].product_key).toBe('DP-ONLY-001')
      expect((await q(`select count(*)::int as n from dpg_catalog.product where product_key = 'DP-ONLY-002'`))[0].n).toBe(1) // the old Card stays (never deleted)
      expect((await q(`select before->>'product_id' as was from dpg_catalog.change_log where batch_id = $1 and table_name = 'sku'`, [r.batch_id]))).toEqual([{ was: was.pid }])
      expect(await ingest(to({ from_product_key: 'DP-ONLY-002', reason: 'official page shows DP-ONLY-002 as a colour of DP-ONLY-001' }))).toMatchObject({ status: 'applied', noop: true })
      expect(await m2Rollback(c)).toMatchObject({ state: 'rolled_back' })
      expect(await id()).toEqual(was)
    })

    it('the published DPG-only examples run end to end exactly as written: create held, read by old slug, activate, listed with the live DPG image', async () => {
      const ex = (f) => JSON.parse(readFileSync(new URL(`../../../docs/project-ca/handoff/examples/${f}`, import.meta.url), 'utf8'))
      expect(await ingest(ex('ingest-dpg-only.example.json'), true)).toMatchObject({ status: 'validated', would_change: true })
      expect(await ingest(ex('ingest-dpg-only.example.json'))).toMatchObject({ status: 'applied', noop: false })
      expect(await opt('ZZ-EXAMPLE-DPG-1')).toBeUndefined() // held until the status change
      const read = await m2ItemRead(c, payload({ schema: READ_SCHEMA, items: [{ legacy_slug: 'zz-example-dpg-1' }, { brand: 'TOTO', code: 'ZZ-EXAMPLE-DPG-OLD' }] }))
      expect(read.found).toBe(2)
      expect(read.items[0]).toMatchObject({ identity: { mfr_code: 'ZZ-EXAMPLE-DPG-1', status: 'held' }, readiness: { blockers: [], activatable: true } })
      expect(await ingest(ex('status-activate.example.json'))).toMatchObject({ status: 'applied', stages: [{ stage: 'status', activated: 1 }] })
      expect(await opt('ZZ-EXAMPLE-DPG-1')).toMatchObject({ image_state: 'live_cdn', can_quote: true, priced: false }) // no price: quote (Liên hệ báo giá)
    })

    it('rollback returns every table of the R2 packages to the state before them (legacy links, codes, media, price, items)', async () => {
      for (let i = 0; i < 10; i += 1) {
        const latest = (await q(`select label from dpg_catalog.import_batch where state = 'applied' order by id desc limit 1`))[0]?.label ?? ''
        if (!/^m2:ingest:(r2|example)-/.test(latest)) break
        await m2Rollback(c)
      }
      expect(await state()).toEqual({ ...base, batch: expect.any(Number), patch: expect.any(Number) })
      expect((await q(`select count(*)::int as n from dpg_catalog.import_batch where state = 'applied' and (label like 'm2:ingest:r2-%' or label like 'm2:ingest:example-%')`))[0].n).toBe(0)
    })
  })
})
