// @vitest-environment node
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { lockCluster, unlockCluster } from './cluster-lock.mjs'
import { validateRequest } from './import-lane.mjs'
import { loadPublicReadSchema } from './load-schema.mjs'
import { encodePayload } from '../handoff/ingest-payload.mjs'
import { INGEST_SCHEMA, READ_SCHEMA, m2Ingest, m2ItemRead, validateItem, validatePackage, validateReadRequest } from './m2-ingest.mjs'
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
    expect(validateItem(item({ source: { ...item().source, authority: 'dpg_legacy' } }))).toContain('SOURCE_AUTHORITY_MUST_BE_MANUFACTURER')
    expect(validateItem(item({ source: { ...item().source, url: 'http://vn.toto.com/x' } }))).toContain('SOURCE_URL_INVALID')
    expect(validateItem(item({ source: { ...item().source, content_sha256: 'abc' } }))).toContain('SOURCE_SHA256_INVALID')
    expect(validateItem(item({ product: { ...item().product, kind: 'kitchen_out_of_scope' } }))).toContain('PRODUCT_KIND_INVALID')
    expect(validateItem(item({ product: { ...item().product, type48: 'bathroom' } }))).toContain('TYPE48_INVALID')
    expect(validateItem(item({ sku: { mfr_code: 'AB CD' } }))).toContain('MFR_CODE_INVALID')
    expect(validateItem(item({ sku: { mfr_code: 'TLG01309BB#PARENT' } }))).toContain('MFR_CODE_INVALID')
    expect(validateItem(item({ sku: { mfr_code: 'X1', msrp_vnd: 5 } }))).toContain('FIELD_NOT_ALLOWED:sku.msrp_vnd') // prices are never item fields
    expect(validateItem(item({ codes: [{ raw_code: 'X1', role: 'legacy_dpg' }] }))).toContain('CODE_ROLE_INVALID')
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

describe('the published examples are executable', () => {
  const read = (f) => JSON.parse(readFileSync(new URL(`../../../docs/project-ca/handoff/examples/${f}`, import.meta.url), 'utf8'))
  it('the example package validates and encodes into the pinned payload the lane decodes; so does the read request', () => {
    const e = encodePayload(read('ingest.example.json'))
    expect(e.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(e.b64.length).toBeLessThan(56000)
    expect(validatePackage(read('ingest.example.json'))).toEqual([])
    expect(encodePayload(read('item-read.example.json')).b64).toMatch(/^[A-Za-z0-9+/]+={0,2}$/)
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
    await loadPublicReadSchema(c)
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
    expect(read.items[1]).toEqual({ seq: 2, found: false, identity: null, attributes: null, content: null, media: null, price: null, voucher: null, eligibility: null })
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
})
