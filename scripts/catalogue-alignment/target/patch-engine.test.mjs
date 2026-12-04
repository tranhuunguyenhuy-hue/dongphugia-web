// @vitest-environment node
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildBundle } from './build-import-bundle.mjs'
import { lockCluster, unlockCluster } from './cluster-lock.mjs'
import { runStages } from './import-lane.mjs'
import { loadCommercialSchema } from './load-schema.mjs'
import { applyPatch, canonicalJson, manifestSha256, rollbackBatchSet, stagePatch } from './patch-engine.mjs'

// The M2.1 patch engine against a real PostgreSQL with the REAL plan DDL (plans 1 and 3, role names mapped to PUBLIC) and a real M1 catalogue
// (the importer fixtures). Skipped unless a loopback server is configured.
const integrationUrl = process.env.CA_CANDIDATE_PG_URL || process.env.POSTGRES_SNAPSHOT_INTEGRATION_URL
const loopback = (() => { try { return ['localhost', '127.0.0.1', '::1'].includes(new URL(integrationUrl ?? '').hostname.replace(/^\[|\]$/g, '')) } catch { return false } })()

describe('patch engine: manifest', () => {
  it('canonical JSON ignores key order and the manifest hash depends on kind, version and rows', () => {
    expect(canonicalJson({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe('{"a":[2,{"c":2,"d":1}],"b":1}')
    const rows = [{ key: { a: 1, b: 2 }, payload: { x: 1 } }]
    const same = [{ payload: { x: 1 }, key: { b: 2, a: 1 } }]
    expect(manifestSha256('content', 'v1', rows)).toBe(manifestSha256('content', 'v1', same))
    expect(manifestSha256('content', 'v1', rows)).not.toBe(manifestSha256('content', 'v2', rows))
    expect(manifestSha256('content', 'v1', rows)).not.toBe(manifestSha256('voucher', 'v1', rows))
    expect(manifestSha256('content', 'v1', rows)).toMatch(/^[0-9a-f]{64}$/)
  })
})

const sha = (n) => String(n).repeat(64).slice(0, 64)
const page = (o) => ({ market: 'VN', parser: 'ca-official-parser/2', specs: [], features: [], finishes: [], images: [], description_chars: 0, ...o, canonical_url: o.url })
const OFFICIAL = [
  page({ brand: 'TOTO', source: 'vn.toto.com', url: 'https://vn.toto.com/ms885dw25/', page_sha256: sha(1), page_title_code: 'MS885DW25', product_code: 'MS885DW25#XW', name: 'Bàn cầu 1 khối kèm nắp rửa điện tử WASHLET', list_price_vnd: 32233000, specs: [['Tâm xả', '305 (mm)']], images: ['https://vn.toto.com/a.png'] }),
  page({ brand: 'TOTO', source: 'vn.toto.com', url: 'https://vn.toto.com/tlg01309bb-6365/', page_sha256: sha(3), page_title_code: 'TLG01309BB', product_code: 'TLG01309BB#PARENT', name: 'Vòi chậu gật gù nóng lạnh', list_price_vnd: 10231000,
    finishes: [{ code: 'TLG01309BB#PARENT', label: 'Trắng bóng', list_price_vnd: 10231000 }, { code: 'TLG01309BB#MBL', label: 'Đen mờ', list_price_vnd: 15590000 }] }),
  page({ brand: 'INAX', source: 'www.inax.com.vn', url: 'https://www.inax.com.vn/vi/products/toilet/bon-cau-1-khoi-ac-969vn/', site_section: 'toilet', page_sha256: sha(8), product_code: 'AC-969VN', name: 'Bồn cầu 1 khối AC-969VN', type_label: 'Bàn cầu 1 khối', list_price_vnd: 6680000, specs: [['Tâm xả', '305 (mm)']] }),
]
const LEGACY = [{ id: 1, sku: 'MS885DW25#XW', b: 'toto', pr: 24175000, lp: 32233000, sp: 24175000 }, { id: 3, sku: 'TLG01309BB#MBL', b: 'toto', pr: 15590000 }, { id: 5, sku: 'AC-969VN/BW1', b: 'inax', pr: 5210000 }]
const COMMERCIAL = LEGACY.map((l) => ({ id: l.id, src: 'hita', pu: '2026-07-02T00:00:00+00:00', iu: null, slug: `legacy-${l.id}` }))
const bundle = () => buildBundle({ official: OFFICIAL, legacy: LEGACY, commercial: COMMERCIAL, specs: {}, images: [], capturedOn: '2026-12-02' })

const DEF = (key, extra = {}) => ({ key: { key }, payload: { label_vi: key, scope: 'sku', value_type: 'text', ...extra } })
const AV = (code, attribute_key, source, payload, brand = 'TOTO') => ({ key: { brand, mfr_code: code, attribute_key, source }, payload })

describe.skipIf(!integrationUrl || !loopback)('patch engine: set-based apply, replay, conflicts and rollback (PostgreSQL, real plan DDL)', () => {
  const dbName = `ca_pe_${process.pid}`
  let admin, c, lock
  const q = async (sql, p = []) => (await c.query(sql, p)).rows
  const stage = (kind, label, rows, version = 'v1', producer = 'claude') => stagePatch(c, { kind, producer, label, version, rows })
  const apply = async (kind, label, rows, version) => applyPatch(c, (await stage(kind, label, rows, version)).id)
  const code = async (p) => { try { await p; return 'OK' } catch (e) { return e.message } }

  beforeAll(async () => {
    lock = await lockCluster(integrationUrl)
    admin = new pg.Client({ connectionString: integrationUrl }); await admin.connect()
    await admin.query(`create database ${dbName}`)
    const u = new URL(integrationUrl); u.pathname = `/${dbName}`
    c = new pg.Client({ connectionString: u.toString() }); await c.connect()
    await loadCommercialSchema(c)
    await runStages(c, bundle()) // a real M1 catalogue: Cards, SKUs, prices, legacy links
  }, 120000)
  afterAll(async () => {
    await c?.end()
    await admin?.query(`drop database if exists ${dbName} with (force)`)
    await admin?.end()
    await unlockCluster(lock)
  })

  it('staging stores the rows under a manifest hash; the same content returns the same patch; bad shapes and kinds are refused', async () => {
    const rows = [DEF('drain_center', { label_vi: 'Tâm xả', value_type: 'number', unit: 'mm', filterable: true })]
    const a = await stage('attribute_def', 'dictionary', rows)
    expect(a).toMatchObject({ existing: false, status: 'staged' })
    expect(await stage('attribute_def', 'dictionary', rows)).toMatchObject({ id: a.id, existing: true })
    expect(await code(stagePatch(c, { kind: 'nope', producer: 'claude', label: 'x', version: 'v', rows }))).toMatch(/PATCH_KIND_NOT_SUPPORTED/)
    expect(await code(stagePatch(c, { kind: 'content', producer: 'someone', label: 'x', version: 'v', rows }))).toBe('PATCH_PRODUCER_INVALID')
    expect(await code(stagePatch(c, { kind: 'content', producer: 'codex', label: 'x', version: 'v', rows: [{ key: 1, payload: {} }] }))).toBe('PATCH_ROW_SHAPE_INVALID')
    expect(await code(stagePatch(c, { kind: 'content', producer: 'codex', label: 'x', version: 'v', rows: [] }))).toBe('PATCH_ROWS_INVALID')
    expect((await q('select count(*)::int n from dpg_catalog.patch_row where patch_id = $1', [a.id]))[0].n).toBe(1)
  })

  it('applies the dictionary and the applicability in one atomic batch each; every written row is in the change log; replaying the same patch is a no-op', async () => {
    const defs = [DEF('drain_center', { label_vi: 'Tâm xả', value_type: 'number', unit: 'mm', filterable: true }), DEF('install_form', { label_vi: 'Kiểu lắp đặt', value_type: 'text' }), DEF('seat_kind', { label_vi: 'Nắp', value_type: 'text' })]
    const r1 = await apply('attribute_def', 'dictionary-2', defs)
    expect(r1).toMatchObject({ status: 'applied', inserted: 3, updated: 0 })
    expect((await q('select count(*)::int n from dpg_catalog.change_log where batch_id = $1 and table_name = $2 and op = $3', [r1.batch_id, 'attribute_def', 'insert']))[0].n).toBe(3)
    const again = await apply('attribute_def', 'dictionary-2', defs) // same content: same manifest, already applied
    expect(again).toMatchObject({ status: 'applied', noop: true })
    const rb = await q('select count(*)::int n from dpg_catalog.import_batch')
    const rule = (type48, attribute_key, requirement) => ({ key: { type48, attribute_key }, payload: { requirement } })
    const r2 = await apply('attribute_applicability', 'applicability-1', [rule('T01', 'install_form', 'essential'), rule('T01', 'drain_center', 'essential'), rule('T01.02', 'drain_center', 'optional')])
    expect(r2).toMatchObject({ status: 'applied', inserted: 3 })
    expect((await q('select count(*)::int n from dpg_catalog.import_batch'))[0].n).toBe(rb[0].n + 1)
    // an exact 48-type row overrides its group row
    const req = await q(`select type48, attribute_key, requirement from dpg_catalog.attribute_required where attribute_key = 'drain_center' order by type48`)
    expect(req.find((x) => x.type48 === 'T01.02')?.requirement ?? 'optional').toBe('optional')
  })

  it('JSON nulls in a payload are real NULLs for the constraints (a known value cannot hide behind a JSON null)', async () => {
    const r = await apply('attribute_def', 'json-null-defs', [DEF('j_text', { label_vi: 'Chữ', value_type: 'text', enum_values: null, unit: null })])
    expect(r).toMatchObject({ status: 'applied', inserted: 1 })
    expect((await q(`select enum_values is null as is_null from dpg_catalog.attribute_def where key = 'j_text'`))[0].is_null).toBe(true)
    const none = await apply('attribute_value', 'json-null-value', [AV('MS885DW25#XW', 'j_text', 'official_page', { state: 'known', value_text: null, value_json: null, evidence: {} })])
    expect(none.rejected[0]).toMatchObject({ reason: 'VALUE_TYPE_MISMATCH' }) // a known value must really carry a value of the dictionary type
  })

  it('applies SKU-scope values with evidence, resolves exact manufacturer codes, and the effective view applies precedence, conflicts and unknowns', async () => {
    const ev = { source_document_id: 1, url: 'https://vn.toto.com/ms885dw25/', label: 'Tâm xả' }
    const r = await apply('attribute_value', 'values-1', [
      AV('MS885DW25#XW', 'drain_center', 'official_page', { value_num: 305, value_unit: 'mm', raw_text: '305 (mm)', evidence: ev }),
      AV('MS885DW25#XW', 'drain_center', 'dpg_legacy', { value_num: 400, value_unit: 'mm', raw_text: '400', evidence: { legacy_product_id: 1 } }),
      AV('MS885DW25#XW', 'install_form', 'official_page', { value_text: '1 khối', raw_text: 'Bàn cầu 1 khối', evidence: ev }),
      AV('TLG01309BB#MBL', 'seat_kind', 'dpg_legacy', { state: 'conflict', value_text: 'đóng êm; rửa cơ', raw_text: 'đóng êm / rửa cơ', evidence: { note: 'two spec lines disagree' } }),
      AV('AC-969VN', 'seat_kind', 'dpg_legacy', { state: 'unknown' }, 'INAX'),
    ])
    expect(r).toMatchObject({ status: 'applied', inserted: 5 }) // 5 rows: 2 official/legacy drain_center, install_form, a conflict, an unknown
    const eff = await q(`select s.mfr_code, e.attribute_key, e.source, e.state, e.value_num::float as num, e.value_text from dpg_catalog.attribute_effective e join dpg_catalog.sku s on s.id = e.sku_id order by 1, 2`)
    const by = (code, key) => eff.find((x) => x.mfr_code === code && x.attribute_key === key)
    expect(by('MS885DW25#XW', 'drain_center')).toMatchObject({ source: 'official_page', state: 'known', num: 305 }) // official page beats DPG legacy
    expect(by('MS885DW25#XW', 'install_form')).toMatchObject({ source: 'official_page', value_text: '1 khối' })
    expect(by('TLG01309BB#MBL', 'seat_kind')).toMatchObject({ state: 'conflict' })
    expect(by('AC-969VN', 'seat_kind')).toMatchObject({ state: 'unknown' })
    // a known value of a lower precedence still beats a stored unknown
    await apply('attribute_value', 'values-2', [AV('AC-969VN', 'seat_kind', 'official_page', { value_text: 'đóng êm', raw_text: 'đóng êm', evidence: ev }, 'INAX')])
    expect((await q(`select e.state, e.source from dpg_catalog.attribute_effective e join dpg_catalog.sku s on s.id = e.sku_id where s.mfr_code = 'AC-969VN' and e.attribute_key = 'seat_kind'`))[0]).toEqual({ state: 'known', source: 'official_page' })
  })

  it('a changed patch updates only the rows that differ and logs their before-image; unchanged rows are not touched', async () => {
    const ev = { url: 'https://vn.toto.com/ms885dw25/' }
    const rows = [
      AV('MS885DW25#XW', 'drain_center', 'official_page', { value_num: 305, value_unit: 'mm', raw_text: '305 (mm)', evidence: { source_document_id: 1, url: ev.url, label: 'Tâm xả' } }), // identical to the stored row
      AV('MS885DW25#XW', 'install_form', 'official_page', { value_text: '1 khối liền', raw_text: 'Bàn cầu 1 khối liền', evidence: ev }), // changed
    ]
    const before = await q(`select v.id::text as id, v.updated_at from dpg_catalog.attribute_value v join dpg_catalog.sku s on s.id = v.sku_id where s.mfr_code = 'MS885DW25#XW' and v.attribute_key = 'drain_center' and v.source = 'official_page'`)
    const r = await apply('attribute_value', 'values-3', rows)
    expect(r).toMatchObject({ status: 'applied', inserted: 0, updated: 1, rows: 1 })
    const log = await q(`select op, before->>'value_text' as old from dpg_catalog.change_log where batch_id = $1`, [r.batch_id])
    expect(log).toEqual([{ op: 'update', old: '1 khối' }])
    const after = await q(`select v.id::text as id, v.updated_at from dpg_catalog.attribute_value v join dpg_catalog.sku s on s.id = v.sku_id where s.mfr_code = 'MS885DW25#XW' and v.attribute_key = 'drain_center' and v.source = 'official_page'`)
    expect(after).toEqual(before) // the identical row was not rewritten
  })

  it('an unknown code, an unknown or wrong-scope attribute and a duplicate key with different payloads reject the whole patch and write nothing', async () => {
    const batches = (await q('select count(*)::int n from dpg_catalog.import_batch'))[0].n
    const values = (await q('select count(*)::int n from dpg_catalog.attribute_value'))[0].n
    const good = AV('MS885DW25#XW', 'seat_kind', 'official_page', { value_text: 'x', raw_text: 'x', evidence: {} })
    const bad1 = await apply('attribute_value', 'bad-1', [good, AV('NO-SUCH-CODE', 'seat_kind', 'official_page', { value_text: 'x', raw_text: 'x', evidence: {} })])
    expect(bad1).toMatchObject({ status: 'rejected', total: 1 })
    expect(bad1.rejected[0]).toMatchObject({ seq: 1, reason: 'KEY_NOT_RESOLVED' })
    expect((await apply('attribute_value', 'bad-2', [AV('MS885DW25#XW', 'not_defined', 'official_page', { value_text: 'x', evidence: {} })])).status).toBe('rejected')
    const bad3 = await apply('attribute_value', 'bad-3', [AV('MS885DW25#XW', 'seat_kind', 'official_page', { value_text: 'a', evidence: {} }), AV('MS885DW25#XW', 'seat_kind', 'official_page', { value_text: 'b', evidence: {} })])
    expect(bad3.rejected[0]).toMatchObject({ reason: 'DUPLICATE_KEY_WITH_DIFFERENT_PAYLOAD' })
    // an identical duplicate is deduplicated, not rejected
    const ok = await apply('attribute_value', 'dupe-ok', [good, good])
    expect(ok).toMatchObject({ status: 'applied', inserted: 1 })
    expect((await q('select count(*)::int n from dpg_catalog.import_batch'))[0].n).toBe(batches + 1)
    expect((await q('select count(*)::int n from dpg_catalog.attribute_value'))[0].n).toBe(values + 1)
    expect((await q(`select status, result->'rejected'->0->>'reason' as reason from dpg_catalog.patch where label = 'bad-1'`))[0]).toEqual({ status: 'rejected', reason: 'KEY_NOT_RESOLVED' })
    expect(await code(applyPatch(c, (await q(`select id::int from dpg_catalog.patch where label = 'bad-1'`))[0].id))).toBe('PATCH_NOT_STAGED:rejected')
  })

  it('typed values: a known value must match the dictionary (enum from the verified list, number with the canonical unit, JSON objects for dimensions and ranges), conflict and unknown carry no value', async () => {
    await apply('attribute_def', 'typed-defs', [
      DEF('t_mode', { label_vi: 'Chế độ', value_type: 'enum', enum_values: [{ value: 'a', label_vi: 'A' }, { value: 'b', label_vi: 'B' }] }),
      DEF('t_len', { label_vi: 'Dài', value_type: 'number', unit: 'mm' }),
      DEF('t_dims', { label_vi: 'Kích thước', value_type: 'dimensions', unit: 'mm' }),
      DEF('t_flag', { label_vi: 'Cờ', value_type: 'boolean' }),
    ])
    const sku = 'MS885DW25#XW'
    const ok = await apply('attribute_value', 'typed-ok', [
      AV(sku, 't_mode', 'official_page', { value_text: 'a', evidence: {} }), AV(sku, 't_len', 'official_page', { value_num: 12.5, value_unit: 'mm', evidence: {} }),
      AV(sku, 't_dims', 'official_page', { value_json: { unit: 'mm', length: 1 }, value_unit: 'mm', evidence: {} }), AV(sku, 't_flag', 'official_page', { value_text: 'true', evidence: {} }),
    ])
    expect(ok).toMatchObject({ status: 'applied', inserted: 4 })
    for (const [name, row] of [['enum outside the verified list', AV(sku, 't_mode', 'dpg_legacy', { value_text: 'c', evidence: {} })],
      ['number in another unit', AV(sku, 't_len', 'dpg_legacy', { value_num: 1, value_unit: 'cm', evidence: {} })],
      ['number without a unit', AV(sku, 't_len', 'dpg_legacy', { value_num: 1, evidence: {} })],
      ['dimensions as text', AV(sku, 't_dims', 'dpg_legacy', { value_text: '1 x 2', value_unit: 'mm', evidence: {} })],
      ['boolean as text', AV(sku, 't_flag', 'dpg_legacy', { value_text: 'yes', evidence: {} })]]) {
      const r = await apply('attribute_value', `typed-bad-${name}`, [row])
      expect(r.rejected?.[0]?.reason, name).toBe('VALUE_TYPE_MISMATCH')
    }
    expect((await apply('attribute_value', 'typed-conflict', [AV(sku, 't_mode', 'dpg_legacy', { state: 'conflict', value_text: 'a; b', evidence: {} })])).status).toBe('applied')
  })

  it('a database constraint refusing a row rejects the patch with the constraint name and leaves nothing behind (approved content needs every editorial field)', async () => {
    const batches = (await q('select count(*)::int n from dpg_catalog.import_batch'))[0].n
    const row = { key: { brand: 'TOTO', product_key: (await q(`select product_key from dpg_catalog.product where brand = 'TOTO' order by id limit 1`))[0].product_key }, payload: { title: 'Bàn cầu một khối TOTO', status: 'approved', authored_by: 'codex' } }
    const r = await apply('content', 'content-incomplete', [row])
    expect(r.status).toBe('rejected')
    expect(r.rejected[0]).toMatchObject({ reason: 'CONSTRAINT_VIOLATION', code: '23514' })
    expect((await q('select count(*)::int n from dpg_catalog.import_batch'))[0].n).toBe(batches)
    expect((await q('select count(*)::int n from dpg_catalog.content'))[0].n).toBe(0)
    const full = { ...row, payload: { title: 'Bàn cầu một khối TOTO MS885', short_description: 'Bàn cầu một khối kèm nắp rửa điện tử, xả xoáy.', long_description: 'x'.repeat(120), seo_title: 'Bàn cầu một khối TOTO MS885', seo_description: 'y'.repeat(80), status: 'approved', authored_by: 'codex', highlights: ['Nắp rửa điện tử'] } }
    expect(await apply('content', 'content-ok', [full])).toMatchObject({ status: 'applied', inserted: 1 })
  })

  it('legacy content fills an empty slot, exact replay is a no-op, and changed legacy content cannot overwrite it', async () => {
    const product_key = (await q(`select p.product_key from dpg_catalog.product p where p.brand = 'TOTO' and not exists (select 1 from dpg_catalog.content c where c.product_id = p.id and c.locale = 'vi') order by p.id limit 1`))[0].product_key
    const row = { key: { brand: 'TOTO', product_key }, payload: { long_description: 'x'.repeat(200), status: 'draft', authored_by: 'dpg_legacy', evidence: { legacy_product_id: 1, source_snapshot_sha256: sha(1) } } }
    expect(await apply('content', 'legacy-content-first', [row])).toMatchObject({ status: 'applied', inserted: 1 })
    expect(await apply('content', 'legacy-content-first', [row])).toMatchObject({ status: 'applied', noop: true })
    const changed = { ...row, payload: { ...row.payload, long_description: 'y'.repeat(200) } }
    const rejected = await apply('content', 'legacy-content-changed', [changed])
    expect(rejected).toMatchObject({ status: 'rejected', total: 1 })
    expect(rejected.rejected[0]).toMatchObject({ reason: 'LEGACY_CONTENT_EXISTS' })
    expect((await q(`select long_description from dpg_catalog.content where product_id = (select id from dpg_catalog.product where brand = 'TOTO' and product_key = $1)`, [product_key]))[0].long_description).toBe('x'.repeat(200))
  })

  it('commercial (stored kind voucher): a voucher is valid only below the selling price of the exact SKU and its linked legacy product; held needs a reason; the whole patch is refused otherwise', async () => {
    const legacyOf = async (code) => Number((await q(`select l.legacy_product_id from dpg_catalog.legacy_link l join dpg_catalog.sku s on s.id = l.sku_id where s.mfr_code = $1`, [code]))[0].legacy_product_id)
    const v = async (code, voucher) => ({ key: { brand: 'TOTO', mfr_code: code }, payload: { legacy_product_id: await legacyOf(code), voucher } })
    const price = (await q(`select s.mfr_code, p.price::bigint as price from dpg_catalog.price p join dpg_catalog.sku s on s.id = p.sku_id where p.status = 'valid' and s.mfr_code = 'MS885DW25#XW'`))[0]
    expect(price).toBeTruthy()
    const tooHigh = await apply('voucher', 'v-high', [await v('MS885DW25#XW', { amount_vnd: Number(price.price), state: 'valid' })])
    expect(tooHigh.rejected[0]).toMatchObject({ reason: 'VOUCHER_NOT_BELOW_PRICE', part: 'voucher' })
    await c.query(`update dpg_catalog.price set status = 'invalidated', invalidated_reason = 'test: no valid price' where sku_id = (select id from dpg_catalog.sku where mfr_code = 'AC-969VN')`) // one SKU without a valid price
    const noPrice = await apply('voucher', 'v-noprice', [{ key: { brand: 'INAX', mfr_code: 'AC-969VN' }, payload: { legacy_product_id: await legacyOf('AC-969VN'), voucher: { amount_vnd: 1000, state: 'valid' } } }])
    expect(noPrice.rejected[0]).toMatchObject({ reason: 'VOUCHER_NOT_BELOW_PRICE' })
    const unlinked = await apply('voucher', 'v-wrong-link', [{ key: { brand: 'TOTO', mfr_code: 'MS885DW25#XW' }, payload: { legacy_product_id: 999999, voucher: { amount_vnd: 1000, state: 'valid' } } }])
    expect(unlinked.rejected[0]).toMatchObject({ reason: 'KEY_NOT_RESOLVED' }) // the exact SKU is not linked to that legacy product
    const ok = await apply('voucher', 'v-ok', [await v('MS885DW25#XW', { amount_vnd: 500000, state: 'valid', conditions: 'Áp dụng một lần khi đặt hàng online', price_status: 'PRICE_VERIFIED', as_of: '2026-07-02T00:00:00+00:00' })])
    expect(ok).toMatchObject({ status: 'applied', inserted: 1 })
    const held = await apply('voucher', 'v-held', [await v('TLG01309BB#MBL', { amount_vnd: 100000, state: 'held' })]) // held without a reason: the table refuses
    expect(held.status).toBe('rejected')
    expect(await apply('voucher', 'v-held-2', [await v('TLG01309BB#MBL', { amount_vnd: 100000, state: 'held', reason: 'canonical price not verified' })])).toMatchObject({ status: 'applied', inserted: 1 })
  })

  it('media_meta: a verified master and its 4:5 derivative of an exact SKU; a derivative needs its master first; a hero grade only on hero kinds; replay changes nothing', async () => {
    const key = { brand: 'TOTO', mfr_code: 'MS885DW25#XW' }
    const master = { url: 'archive://governance-archive@aa42b8e2/ca-e01/batch-02/MS885DW25_XW.png', source: 'manufacturer_site', rights: 'manufacturer_authorized', role: 'photo', status: 'selected', selection_reason: 'd06_master',
      kind: 'hero_master', hero_grade: 'B', sha256: 'a'.repeat(64), width: 1500, height: 1500, bytes: 123456, has_alpha: true, storage_ref: 'archive:codex/ca-e01-623@a5303a21:ca-e01/batch-02/MS885DW25_XW.png', verified: true }
    const derivative = { ...master, url: 'archive://governance-archive@aa42b8e2/ca-e01/m2-01/listing-4x5/TOTO_VN_MS885DW25_XW.webp', kind: 'listing_derivative', aspect: '4:5', width: 960, height: 1200, bytes: 99000, sha256: 'b'.repeat(64), derivative_of_url: master.url }
    expect(await apply('media_meta', 'm-derivative-first', [{ key, payload: derivative }])).toMatchObject({ status: 'rejected', rejected: [{ reason: 'KEY_NOT_RESOLVED' }] })
    expect(await apply('media_meta', 'm-master', [{ key, payload: master }])).toMatchObject({ status: 'applied', inserted: 1 })
    expect(await apply('media_meta', 'm-derivative', [{ key, payload: derivative }])).toMatchObject({ status: 'applied', inserted: 1 })
    const rows = await q(`select m.kind, m.hero_grade, m.aspect, m.verified, m.sku_id is not null as sku_bound, m.product_id is null as product_null, (select d.kind from dpg_catalog.media d where d.id = m.derivative_of) as master_kind from dpg_catalog.media m where m.url like 'archive://%' order by m.kind`)
    expect(rows).toEqual([
      { kind: 'hero_master', hero_grade: 'B', aspect: null, verified: true, sku_bound: true, product_null: true, master_kind: null },
      { kind: 'listing_derivative', hero_grade: 'B', aspect: '4:5', verified: true, sku_bound: true, product_null: true, master_kind: 'hero_master' }])
    expect(await apply('media_meta', 'm-derivative-replay', [{ key, payload: derivative }])).toMatchObject({ status: 'applied', noop: true })
    const badGrade = { ...master, url: 'archive://x/photo.png', kind: 'photo', hero_grade: 'A' } // a gallery photo never carries a hero grade
    expect(await apply('media_meta', 'm-bad-grade', [{ key, payload: badGrade }])).toMatchObject({ status: 'rejected', rejected: [{ reason: 'CONSTRAINT_VIOLATION' }] })
    const gradeD = { ...master, url: 'archive://x/d.png', hero_grade: 'D' } // temporary grade D is not a grade: the table refuses it, a D asset is kept as a candidate without a grade
    expect(await apply('media_meta', 'm-grade-d', [{ key, payload: gradeD }])).toMatchObject({ status: 'rejected' })
  })

  it('rolls back the latest batch exactly (set-based): updates restored from the before-image, inserts removed; only the latest batch; the patch is reopened by restaging', async () => {
    const ev = { url: 'https://vn.toto.com/ms885dw25/' }
    const latestBefore = (await q(`select max(id)::text id from dpg_catalog.import_batch where state = 'applied'`))[0].id
    const older = String(Number(latestBefore) - 1)
    expect(await code(rollbackBatchSet(c, older))).toMatch(/^NOT_LATEST_BATCH/)
    const rows = [
      AV('MS885DW25#XW', 'install_form', 'official_page', { value_text: 'đổi để hoàn tác', raw_text: 'x', evidence: ev }), // update of an existing row
      AV('AC-969VN', 'install_form', 'official_page', { value_text: 'mới', raw_text: 'mới', evidence: ev }, 'INAX'), // insert
    ]
    const staged = await stage('attribute_value', 'to-roll-back', rows)
    const r = await applyPatch(c, staged.id)
    expect(r).toMatchObject({ status: 'applied', inserted: 1, updated: 1 })
    const state = () => q(`select s.mfr_code, v.attribute_key, v.value_text from dpg_catalog.attribute_value v join dpg_catalog.sku s on s.id = v.sku_id where v.source = 'official_page' and v.attribute_key = 'install_form' and s.mfr_code in ('MS885DW25#XW', 'AC-969VN') order by 1`)
    expect((await state()).map((x) => x.value_text)).toEqual(['mới', 'đổi để hoàn tác'])
    const rb = await rollbackBatchSet(c, r.batch_id)
    expect(rb).toMatchObject({ state: 'rolled_back', tables: { attribute_value: { restored: 1, removed: 1 } } })
    expect((await state()).map((x) => x.value_text)).toEqual(['1 khối liền']) // the update is restored, the insert is gone
    expect((await q('select status from dpg_catalog.patch where id = $1', [staged.id]))[0].status).toBe('rolled_back')
    expect((await q('select state from dpg_catalog.import_batch where id = $1', [r.batch_id]))[0].state).toBe('rolled_back')
    // forward recovery: restaging identical content reopens the same patch and applies it again
    const again = await stage('attribute_value', 'to-roll-back', rows)
    expect(again).toMatchObject({ id: staged.id, existing: true, status: 'staged' })
    expect(await applyPatch(c, again.id)).toMatchObject({ status: 'applied', inserted: 1, updated: 1 })
  })

  it('a batch that touches tables outside the engine is refused by the set-based rollback (the M1 importer rolls those back)', async () => {
    const m1 = (await q(`select max(id)::text id from dpg_catalog.import_batch where state = 'applied' and label not like 'm2:%'`))[0].id
    await c.query(`update dpg_catalog.import_batch set state = 'rolled_back' where label like 'm2:%' and state = 'applied'`) // park the M2 batches: now the latest applied is an M1 batch
    expect(await code(rollbackBatchSet(c, m1))).toMatch(/^BATCH_NOT_WRITTEN_BY_THE_PATCH_ENGINE/)
  })
})
