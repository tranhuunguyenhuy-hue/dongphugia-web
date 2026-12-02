// @vitest-environment node
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildBundle } from './build-import-bundle.mjs'
import { lockCluster, unlockCluster } from './cluster-lock.mjs'
import { runStages, validateRequest } from './import-lane.mjs'
import { loadFoundationSchema } from './load-schema.mjs'
import { m2Rollback, m2Status } from './m2-ops.mjs'
import { buildVoucherRows, decideVoucher, decodePayload, m2Vouchers, parsePayload } from './m2-vouchers.mjs'

const pack = (lines) => { const text = `${lines.join('\n')}\n`; return { text, payloadGzB64: gzipSync(text).toString('base64'), payloadSha256: createHash('sha256').update(text, 'utf8').digest('hex') } }

describe('M2.4 voucher payload and money rules (pure)', () => {
  it('decodes only the exact pinned bytes: wrong sha256, bad base64 and non-gzip are refused', () => {
    const p = pack(['1,500000,24175000,1795000000'])
    expect(decodePayload(p.payloadGzB64, p.payloadSha256)).toBe(p.text)
    expect(() => decodePayload(p.payloadGzB64, '0'.repeat(64))).toThrow('PAYLOAD_SHA256_MISMATCH')
    expect(() => decodePayload(p.payloadGzB64, 'xyz')).toThrow('PAYLOAD_SHA256_REQUIRED')
    expect(() => decodePayload('not base64!', p.payloadSha256)).toThrow('PAYLOAD_NOT_BASE64')
    expect(() => decodePayload(Buffer.from('plain text, not gzip').toString('base64'), p.payloadSha256)).toThrow('PAYLOAD_NOT_GZIP')
  })
  it('parses strictly: four positive integers per line, ascending unique ids, no blanks', () => {
    expect(parsePayload('1,500,1000,9\n2,600,2000,9\n')).toEqual([
      { legacy_product_id: 1, voucher_vnd: 500, canonical_effective_vnd: 1000, checked_epoch: 9 },
      { legacy_product_id: 2, voucher_vnd: 600, canonical_effective_vnd: 2000, checked_epoch: 9 }])
    for (const bad of ['1,500,1000\n', '1,500,1000,9,7\n', '1,0,1000,9\n', '1,5.5,1000,9\n', '1,500,1000,9\n\n2,5,5,9\n', '2,5,5,9\n1,5,5,9\n', '1,5,5,9\n1,6,6,9\n', 'a,5,5,9\n', '']) expect(() => parsePayload(bad)).toThrow()
  })
  it('judges a voucher by money rules only: valid needs the same basis price and a strictly smaller voucher; everything else is held or in conflict with a reason', () => {
    expect(decideVoucher({ voucher_vnd: 500000, canonical_effective_vnd: 24175000, price: 24175000 })).toEqual({ state: 'valid', reason: null })
    expect(decideVoucher({ voucher_vnd: 500000, canonical_effective_vnd: 24175000, price: null })).toEqual({ state: 'held', reason: 'NO_VALID_PRICE' })
    expect(decideVoucher({ voucher_vnd: 500000, canonical_effective_vnd: 23000000, price: 24175000 })).toEqual({ state: 'conflict', reason: 'PRICE_BASIS_MISMATCH' })
    expect(decideVoucher({ voucher_vnd: 24175000, canonical_effective_vnd: 24175000, price: 24175000 })).toEqual({ state: 'conflict', reason: 'VOUCHER_NOT_BELOW_PRICE' })
    expect(decideVoucher({ voucher_vnd: 30000000, canonical_effective_vnd: 24175000, price: 24175000 })).toEqual({ state: 'conflict', reason: 'VOUCHER_NOT_BELOW_PRICE' })
  })
  it('refuses an ambiguous link and two legacy products for one SKU; counts the unlinked', () => {
    const row = (id, code, price = 1000) => ({ legacy_product_id: id, match: 'exact', brand: 'TOTO', market: 'VN', mfr_code: code, price })
    const p = (id) => ({ legacy_product_id: id, voucher_vnd: 100, canonical_effective_vnd: 1000, checked_epoch: 1 })
    expect(() => buildVoucherRows([p(1)], [row(1, 'A'), row(1, 'B')])).toThrow('AMBIGUOUS_LEGACY_LINK')
    expect(() => buildVoucherRows([p(1), p(2)], [row(1, 'A'), row(2, 'A')])).toThrow('TWO_LEGACY_PRODUCTS_ONE_SKU')
    const r = buildVoucherRows([p(1), p(2)], [row(1, 'A'), { legacy_product_id: 2, match: null, brand: null, market: null, mfr_code: null, price: null }])
    expect(r.unlinked).toEqual([2])
    expect(r.patchRows).toHaveLength(1)
    expect(r.patchRows[0]).toMatchObject({ key: { brand: 'TOTO', market: 'VN', mfr_code: 'A' }, payload: { amount_vnd: 100, state: 'valid', legacy_product_id: 1, source: 'dpg_legacy' } })
  })
  it('the lane request needs the payload and its sha256 for m2-vouchers only', () => {
    const p = pack(['1,500,1000,9'])
    expect(validateRequest({ operation: 'm2-vouchers' })).toBe('PAYLOAD_REQUIRED')
    expect(validateRequest({ operation: 'm2-vouchers', payloadGzB64: p.payloadGzB64 })).toBe('PAYLOAD_REQUIRED')
    expect(validateRequest({ operation: 'm2-vouchers', payloadGzB64: p.payloadGzB64, payloadSha256: p.payloadSha256 })).toBeNull()
    expect(validateRequest({ operation: 'm2-status' })).toBeNull()
  })
})

// The operation against a real PostgreSQL with the REAL plan DDL and a real M1 catalogue loaded from importer fixtures.
const integrationUrl = process.env.CA_CANDIDATE_PG_URL || process.env.POSTGRES_SNAPSHOT_INTEGRATION_URL
const loopback = (() => { try { return ['localhost', '127.0.0.1', '::1'].includes(new URL(integrationUrl ?? '').hostname.replace(/^\[|\]$/g, '')) } catch { return false } })()
const sha = (n) => String(n).repeat(64).slice(0, 64)
const page = (o) => ({ market: 'VN', parser: 'ca-official-parser/2', specs: [], features: [], finishes: [], images: [], description_chars: 0, ...o, canonical_url: o.url })
const OFFICIAL = [
  page({ brand: 'TOTO', source: 'vn.toto.com', url: 'https://vn.toto.com/ms885dw25/', page_sha256: sha(1), page_title_code: 'MS885DW25', product_code: 'MS885DW25#XW', name: 'Bàn cầu 1 khối kèm nắp rửa điện tử WASHLET', list_price_vnd: 32233000,
    size: 'L722 x W386 x H546 (mm)', specs: [['Tâm xả', '305 (mm)']] }),
  page({ brand: 'TOTO', source: 'vn.toto.com', url: 'https://vn.toto.com/tlg01309bb-6365/', page_sha256: sha(3), page_title_code: 'TLG01309BB', product_code: 'TLG01309BB#PARENT', name: 'Vòi chậu gật gù nóng lạnh', list_price_vnd: 10231000,
    finishes: [{ code: 'TLG01309BB#PARENT', label: 'Trắng bóng', list_price_vnd: 10231000 }, { code: 'TLG01309BB#MBL', label: 'Đen mờ', list_price_vnd: 15590000 }] }),
]
const LEGACY = [{ id: 1, sku: 'MS885DW25#XW', b: 'toto', pr: 24175000, lp: 32233000, sp: 24175000 }, { id: 3, sku: 'TLG01309BB#MBL', b: 'toto', pr: 15590000 }]
const COMMERCIAL = LEGACY.map((l) => ({ id: l.id, src: 'hita', pu: '2026-07-02T00:00:00+00:00', iu: null, slug: `legacy-${l.id}` }))

describe.skipIf(!integrationUrl || !loopback)('M2.4 voucher reconciliation (PostgreSQL, real plan DDL, fixture catalogue)', () => {
  const dbName = `ca_m2v_${process.pid}`
  let admin, c, lock
  const q = async (sql, p = []) => (await c.query(sql, p)).rows

  beforeAll(async () => {
    lock = await lockCluster(integrationUrl)
    admin = new pg.Client({ connectionString: integrationUrl }); await admin.connect()
    await admin.query(`create database ${dbName}`)
    const u = new URL(integrationUrl); u.pathname = `/${dbName}`
    c = new pg.Client({ connectionString: u.toString() }); await c.connect()
    await loadFoundationSchema(c)
    await runStages(c, buildBundle({ official: OFFICIAL, legacy: LEGACY, commercial: COMMERCIAL, specs: {}, images: [], capturedOn: '2026-12-02' }))
  }, 120000)
  afterAll(async () => {
    await c?.end()
    await admin?.query(`drop database if exists ${dbName} with (force)`)
    await admin?.end()
    await unlockCluster(lock)
  })

  it('writes a valid voucher only on the same price basis and keeps the rest as a conflict with its reason; an unlinked legacy id writes nothing', async () => {
    const p = pack(['1,500000,24175000,1795000000', '3,800000,14000000,1795000000', '999,100000,5000000,1795000000'])
    const r = await m2Vouchers(c, p)
    expect(r).toMatchObject({ payload_rows: 3, resolved: 2, unlinked: 1, by_state: { valid: 1, conflict: 1 }, by_reason: { PRICE_BASIS_MISMATCH: 1 }, patch: { status: 'applied' } })
    const rows = await q(`select s.mfr_code, v.amount_vnd::float as amount, v.state, v.reason, v.legacy_product_id, v.price_status, v.stacking, v.applies_to, v.source from dpg_catalog.voucher v join dpg_catalog.sku s on s.id = v.sku_id order by s.mfr_code`)
    expect(rows).toEqual([
      { mfr_code: 'MS885DW25#XW', amount: 500000, state: 'valid', reason: null, legacy_product_id: 1, price_status: 'PRICE_VERIFIED', stacking: 'single_use', applies_to: 'retail_cart', source: 'dpg_legacy' },
      { mfr_code: 'TLG01309BB#MBL', amount: 800000, state: 'conflict', reason: 'PRICE_BASIS_MISMATCH', legacy_product_id: 3, price_status: 'PRICE_VERIFIED', stacking: 'single_use', applies_to: 'retail_cart', source: 'dpg_legacy' },
    ])
    // the price rows are untouched: a voucher never rewrites a price
    expect((await q(`select p.price::float as price from dpg_catalog.price p join dpg_catalog.sku s on s.id = p.sku_id where s.mfr_code = 'MS885DW25#XW'`))[0].price).toBe(24175000)
  })

  it('replaying the same payload changes nothing; a new decision updates only the changed row and keeps its before-image', async () => {
    const batches = (await q(`select count(*)::int n from dpg_catalog.import_batch`))[0].n
    const again = await m2Vouchers(c, pack(['1,500000,24175000,1795000000', '3,800000,14000000,1795000000', '999,100000,5000000,1795000000']))
    expect(again.patch).toMatchObject({ existing: true })
    expect((await q(`select count(*)::int n from dpg_catalog.import_batch`))[0].n).toBe(batches)
    const changed = await m2Vouchers(c, pack(['1,500000,24175000,1795000000', '3,800000,15590000,1795000000']))
    expect(changed.by_state).toEqual({ valid: 2 }) // the canonical price now agrees with the one held for the SKU: the conflict resolves
    expect(changed.patch).toMatchObject({ status: 'applied', updated: 1 })
    expect((await q(`select state, reason from dpg_catalog.voucher v join dpg_catalog.sku s on s.id = v.sku_id where s.mfr_code = 'TLG01309BB#MBL'`))[0]).toEqual({ state: 'valid', reason: null })
    expect((await q(`select count(*)::int n from dpg_catalog.change_log l join dpg_catalog.import_batch b on b.id = l.batch_id where b.label like 'm2:voucher%' and l.before is not null`))[0].n).toBeGreaterThanOrEqual(1)
  })

  it('a voucher not strictly below the price is a conflict (the engine would also refuse it as valid); rollback restores the previous state exactly', async () => {
    const r = await m2Vouchers(c, pack(['1,24175000,24175000,1795000000', '3,800000,15590000,1795000000']))
    expect(r.by_reason).toEqual({ VOUCHER_NOT_BELOW_PRICE: 1 })
    expect((await q(`select state, reason from dpg_catalog.voucher v join dpg_catalog.sku s on s.id = v.sku_id where s.mfr_code = 'MS885DW25#XW'`))[0]).toEqual({ state: 'conflict', reason: 'VOUCHER_NOT_BELOW_PRICE' })
    const rolled = await m2Rollback(c)
    expect(rolled).toBeTruthy()
    expect((await q(`select state, reason from dpg_catalog.voucher v join dpg_catalog.sku s on s.id = v.sku_id where s.mfr_code = 'MS885DW25#XW'`))[0]).toEqual({ state: 'valid', reason: null })
  })

  it('an unresolved voucher blocks the commerce gate of its SKU (honest completeness) while a valid one passes it', async () => {
    await m2Vouchers(c, pack(['1,500000,24175000,1795000000', '3,800001,14000000,1795000000'])) // a new manifest: the earlier identical patch is already applied and a replay changes nothing
    const s = await m2Status(c)
    const states = Object.fromEntries((await q(`select s.mfr_code, v.state from dpg_catalog.voucher v join dpg_catalog.sku s on s.id = v.sku_id`)).map((x) => [x.mfr_code, x.state]))
    expect(states).toEqual({ 'MS885DW25#XW': 'valid', 'TLG01309BB#MBL': 'conflict' })
    const commerce = (brand) => s.completeness.brands[brand]?.commerce ?? 0
    // the faucet Card has a SKU in conflict, the toilet Card a valid voucher: only one of the two TOTO Cards passes commerce
    expect(commerce('TOTO')).toBe(1)
  })
})
