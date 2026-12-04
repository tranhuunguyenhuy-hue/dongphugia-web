// @vitest-environment node
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildBundle } from './build-import-bundle.mjs'
import { lockCluster, unlockCluster } from './cluster-lock.mjs'
import { runStages, validateRequest } from './import-lane.mjs'
import { loadCommercialSchema } from './load-schema.mjs'
import { decodePayload } from './pinned-payload.mjs'
import { EPOCH_BASE, buildCommercialRows, decideCommercial, m2Commercial, parseCommercialPayload } from './m2-commercial.mjs'
import { m2Normalize, m2Rollback, m2Status } from './m2-ops.mjs'
import { applyPatch, stagePatch } from './patch-engine.mjs'

const pack = (lines) => { const text = `${lines.join('\n')}\n`; return { text, payloadGzB64: gzipSync(text).toString('base64'), payloadSha256: createHash('sha256').update(text, 'utf8').digest('hex') } }
const EP = 458000 // seconds after EPOCH_BASE

describe('M2 pinned payload (pure)', () => {
  it('decodes only the exact pinned bytes: wrong sha256, bad base64 and non-gzip are refused', () => {
    const p = pack(['N,1'])
    expect(decodePayload(p.payloadGzB64, p.payloadSha256)).toBe(p.text)
    expect(() => decodePayload(p.payloadGzB64, '0'.repeat(64))).toThrow('PAYLOAD_SHA256_MISMATCH')
    expect(() => decodePayload(p.payloadGzB64, 'xyz')).toThrow('PAYLOAD_SHA256_REQUIRED')
    expect(() => decodePayload('not base64!', p.payloadSha256)).toThrow('PAYLOAD_NOT_BASE64')
    expect(() => decodePayload(Buffer.from('plain text, not gzip').toString('base64'), p.payloadSha256)).toThrow('PAYLOAD_NOT_GZIP')
  })
})

describe('M2 D01 commercial payload and decisions (pure)', () => {
  it('parses the six line classes strictly; ids ascending and unique', () => {
    expect(parseCommercialPayload('S,1,5\nV,2,500,5\nU,3,1000,800,,5\nL,4,1000,800,100,5\nC,5,5\nD,6,5\nQ,7,5\nX,8,5\nN,9\n')).toEqual([
      { cls: 'S', id: 1, ep: 5 }, { cls: 'V', id: 2, voucher: 500, ep: 5 }, { cls: 'U', id: 3, regular: 1000, promo: 800, voucher: null, ep: 5 },
      { cls: 'L', id: 4, regular: 1000, promo: 800, voucher: 100, ep: 5 }, { cls: 'C', id: 5, ep: 5 }, { cls: 'D', id: 6, ep: 5 },
      { cls: 'Q', id: 7, ep: 5 }, { cls: 'X', id: 8, ep: 5 }, { cls: 'N', id: 9 }])
    for (const bad of ['', 'Y,1,5\n', 'S,1\n', 'V,1,0,5\n', 'U,1,1000,800,5\n', 'N,1,2\n', 'S,2,5\nS,1,5\n', 'S,1,5\nS,1,5\n', 'S,a,5\n', 'U,1,-5,,,5\n', 'L,1,1000,800,,0\n']) expect(() => parseCommercialPayload(bad), bad).toThrow()
  })
  const key = { brand: 'TOTO', market: 'VN', mfr_code: 'A' }
  const priced = (o = {}) => ({ price: { list_price: 1000, sale_price: 800, price: 800, status: 'valid', as_of: '2026-07-02T00:00:00+00:00', source: 'dpg_hita', basis: 'exact', invalidated_reason: null, ...o }, voucher: null, match: 'exact' })
  it('a website record equal to the old valid record confirms it (the legacy sale column is an artefact and ignored)', () => {
    const d = decideCommercial({ cls: 'U', id: 1, regular: 1000, promo: 800, voucher: 100, ep: EP }, priced({ sale_price: null }), key)
    expect(d).toMatchObject({ outcome: 'confirmed', price_changed: false, voucher: 'valid' })
    expect(d.row.payload.price).toBeUndefined()
    expect(d.row.payload.website).toMatchObject({ outcome: 'confirmed', applied: true, list_price: 1000, sale_price: 800, price: 800, voucher_vnd: 100 })
    expect(d.row.payload.legacy).toMatchObject({ applied: true, reason: 'confirmed_by_website_record' })
  })
  it('a different coherent website record replaces the price, keeps the old one as history and carries the base it expects', () => {
    const d = decideCommercial({ cls: 'U', id: 1, regular: 1200, promo: 900, voucher: 100, ep: EP }, priced(), key)
    expect(d).toMatchObject({ outcome: 'updated', price_changed: true, voucher: 'valid' })
    expect(d.row.payload.price).toMatchObject({ source: 'dpg_manual', list_price: 1200, sale_price: 900, price: 900, status: 'valid', basis: 'exact', as_of: new Date((EPOCH_BASE + EP) * 1000).toISOString() })
    expect(d.row.payload.expect).toEqual({ list_price: 1000, sale_price: 800, price: 800 })
    expect(d.row.payload.legacy).toMatchObject({ applied: false, reason: 'superseded_by_website_record' })
  })
  it('B01 legacy priority confirms an equal tuple with a different observation time without a TEST write', () => {
    const cur = priced({ source: 'dpg_manual', as_of: new Date((EPOCH_BASE + EP - 99) * 1000).toISOString() })
    cur.voucher = { amount_vnd: 100, state: 'valid' }
    const row = { cls: 'L', id: 1, regular: 1000, promo: 800, voucher: 100, ep: EP }
    const d = decideCommercial(row, cur, key)
    expect(d).toMatchObject({ row: null, outcome: 'verified_unchanged', price_changed: false, voucher: null })
    const built = buildCommercialRows([row], [{ legacy_product_id: 1, match: 'exact', sku_id: 10, brand: 'TOTO', market: 'VN', mfr_code: 'A', price: { ...cur.price, legacy_product_id: 1 }, voucher: cur.voucher }])
    expect(built.rows).toEqual([])
    expect(built.counts).toMatchObject({ verified_unchanged: 1, outcome: { verified_unchanged: 1 } })
  })
  it('B01 legacy priority supersedes a different TEST tuple and holds an older voucher when the source has no verified voucher', () => {
    const cur = priced({ source: 'dpg_manual', as_of: new Date((EPOCH_BASE + EP - 99) * 1000).toISOString() })
    cur.voucher = { amount_vnd: 100, state: 'valid' }
    const d = decideCommercial({ cls: 'L', id: 1, regular: 1200, promo: 900, voucher: null, ep: EP }, cur, key)
    expect(d).toMatchObject({ outcome: 'updated', price_changed: true, voucher: 'held' })
    expect(d.row.payload.price).toMatchObject({ list_price: 1200, sale_price: 900, price: 900, status: 'valid' })
    expect(d.row.payload.website.reason).toBe('owner_legacy_priority_superseded_test_catalogue')
    expect(d.row.payload.voucher).toMatchObject({ amount_vnd: 100, state: 'held', reason: 'LEGACY_PRICE_HAS_NO_VERIFIED_VOUCHER' })
  })
  it('B01 rejects a same-observation price mismatch and refuses non-evidenced identity', () => {
    const cur = priced({ source: 'dpg_manual', as_of: new Date((EPOCH_BASE + EP) * 1000).toISOString() })
    expect(() => decideCommercial({ cls: 'L', id: 1, regular: 1200, promo: 900, voucher: null, ep: EP }, cur, key)).toThrow('LEGACY_PRIORITY_REPLAY_MISMATCH')
    expect(() => decideCommercial({ cls: 'L', id: 1, regular: 1200, promo: 900, voucher: null, ep: EP }, { ...cur, match: 'review' }, key)).toThrow('LEGACY_IDENTITY_NOT_TRUSTED')
  })
  it('B01 explicit quote and discontinued states invalidate the price and hold an old valid voucher', () => {
    const cur = priced({ source: 'dpg_manual', as_of: new Date((EPOCH_BASE + EP - 99) * 1000).toISOString() })
    cur.voucher = { amount_vnd: 100, state: 'valid' }
    const quote = decideCommercial({ cls: 'Q', id: 1, ep: EP }, cur, key)
    expect(quote).toMatchObject({ outcome: 'withdrawn', price_changed: true, voucher: 'held' })
    expect(quote.row.payload.price).toMatchObject({ status: 'invalidated', invalidated_reason: 'website_contact_for_quote' })
    expect(quote.row.payload.voucher).toMatchObject({ state: 'held', price_status: 'CONTACT_VERIFIED' })
    const discontinued = decideCommercial({ cls: 'X', id: 1, ep: EP }, cur, key)
    expect(discontinued.row.payload.price).toMatchObject({ status: 'invalidated', invalidated_reason: 'website_discontinued' })
    expect(discontinued.row.payload.voucher).toMatchObject({ state: 'held', price_status: 'DISCONTINUED' })
  })
  it('B01 keeps a valid TEST price as fallback only when no valid legacy selling tuple is supplied', () => {
    const cur = priced({ source: 'dpg_manual' })
    expect(decideCommercial({ cls: 'N', id: 1 }, cur, key)).toMatchObject({ outcome: 'fallback', price_changed: false, row: null })
  })
  it('no old valid price and a verified website record: a new price; an incoherent record: conflict and the old valid price is kept', () => {
    expect(decideCommercial({ cls: 'U', id: 1, regular: 1200, promo: null, voucher: null, ep: EP }, { price: null, voucher: null, match: 'adapter_rule' }, key)).toMatchObject({ outcome: 'new', price_changed: true })
    const d = decideCommercial({ cls: 'U', id: 1, regular: 1000, promo: 1000, voucher: 50, ep: EP }, priced(), key)
    expect(d).toMatchObject({ outcome: 'conflict', price_changed: false, voucher: 'conflict' })
    expect(d.row.payload.price).toBeUndefined()
    expect(d.row.payload.legacy).toMatchObject({ applied: true, reason: 'newer_record_incoherent' })
  })
  it('a voucher not below the new price is a conflict, never applied', () => {
    expect(decideCommercial({ cls: 'U', id: 1, regular: 1200, promo: 900, voucher: 900, ep: EP }, priced(), key)).toMatchObject({ outcome: 'updated', voucher: 'conflict' })
  })
  it('contact-for-quote and discontinued withdraw the old price (kept as history, never erased); an absent record falls back to the old valid data', () => {
    const c = decideCommercial({ cls: 'C', id: 1, ep: EP }, priced(), key)
    expect(c).toMatchObject({ outcome: 'withdrawn', price_changed: true })
    expect(c.row.payload.price).toMatchObject({ status: 'invalidated', invalidated_reason: 'website_contact_for_quote', price: 800 })
    expect(decideCommercial({ cls: 'D', id: 1, ep: EP }, priced(), key).row.payload.price.invalidated_reason).toBe('website_discontinued')
    expect(decideCommercial({ cls: 'D', id: 1, ep: EP }, { price: null, voucher: null }, key)).toMatchObject({ outcome: 'withdrawn', price_changed: false })
    const n = decideCommercial({ cls: 'N', id: 1 }, priced(), key)
    expect(n).toMatchObject({ outcome: 'fallback', price_changed: false })
    expect(n.row.payload.legacy).toMatchObject({ applied: true, reason: 'no_newer_valid_website_record' })
    expect(decideCommercial({ cls: 'N', id: 1 }, { price: null, voucher: null }, key)).toMatchObject({ outcome: 'absent', row: null })
  })
  it('an observation already applied is skipped; a second, different website export is refused (it needs an explicit supersession step)', () => {
    const cur = priced({ list_price: 1200, sale_price: 900, price: 900, source: 'dpg_manual', as_of: new Date((EPOCH_BASE + EP) * 1000).toISOString() })
    expect(decideCommercial({ cls: 'U', id: 1, regular: 1200, promo: 900, voucher: null, ep: EP }, cur, key)).toMatchObject({ outcome: 'already_applied', row: null })
    expect(() => decideCommercial({ cls: 'U', id: 1, regular: 1300, promo: 900, voucher: null, ep: EP }, cur, key)).toThrow('WEBSITE_REPLAY_MISMATCH')
    expect(() => decideCommercial({ cls: 'U', id: 1, regular: 1300, promo: 900, voucher: null, ep: EP + 99 }, cur, key)).toThrow('SECOND_WEBSITE_EXPORT_NEEDS_A_SUPERSESSION_STEP')
  })
  it('refuses an ambiguous link, resolves two legacy products on one SKU deterministically and counts the unlinked', () => {
    const row = (id, code) => ({ legacy_product_id: id, match: 'exact', sku_id: id, brand: 'TOTO', market: 'VN', mfr_code: code, price: null, voucher: null })
    const w = (id) => ({ cls: 'N', id })
    expect(() => buildCommercialRows([w(1)], [row(1, 'A'), row(1, 'B')])).toThrow('AMBIGUOUS_LEGACY_LINK')
    // two legacy products on ONE exact SKU: the product the current price follows wins, else the exact link over the adapter link; undecidable = both skipped and counted
    const two = (followed, matches) => [{ ...row(1, 'A'), match: matches[0], price: followed === 1 ? { legacy_product_id: 1 } : null }, { ...row(2, 'A'), match: matches[1], price: followed === 2 ? { legacy_product_id: 2 } : null }]
    expect(buildCommercialRows([w(1), w(2)], two(2, ['exact', 'adapter_rule'])).counts).toMatchObject({ alternate_product_skipped: 1, ambiguous_two_products: 0, outcome: { absent: 1 } })
    expect(buildCommercialRows([w(1), w(2)], two(0, ['adapter_rule', 'exact'])).counts).toMatchObject({ alternate_product_skipped: 1, ambiguous_two_products: 0 })
    expect(buildCommercialRows([w(1), w(2)], two(0, ['exact', 'exact'])).counts).toMatchObject({ alternate_product_skipped: 0, ambiguous_two_products: 2, outcome: {} })
    expect(buildCommercialRows([w(1)], [{ legacy_product_id: 1, match: null, mfr_code: null }]).counts.unlinked).toBe(1)
  })
  it('the lane request needs the payload and its sha256 for m2-commercial', () => {
    expect(validateRequest({ operation: 'm2-commercial' })).toBe('PAYLOAD_REQUIRED')
    const p = pack(['N,1'])
    expect(validateRequest({ operation: 'm2-commercial', payloadGzB64: p.payloadGzB64, payloadSha256: p.payloadSha256 })).toBeNull()
  })
})

const integrationUrl = process.env.CA_CANDIDATE_PG_URL || process.env.POSTGRES_SNAPSHOT_INTEGRATION_URL
const loopback = (() => { try { return ['localhost', '127.0.0.1', '::1'].includes(new URL(integrationUrl ?? '').hostname.replace(/^\[|\]$/g, '')) } catch { return false } })()
const sha = (n) => String(n).repeat(64).slice(0, 64)
const page = (o) => ({ market: 'VN', parser: 'ca-official-parser/2', specs: [], features: [], finishes: [], images: [], description_chars: 0, ...o, canonical_url: o.url })
const OFFICIAL = [
  page({ brand: 'TOTO', source: 'vn.toto.com', url: 'https://vn.toto.com/ms885dw25/', page_sha256: sha(1), page_title_code: 'MS885DW25', product_code: 'MS885DW25#XW', name: 'Bàn cầu 1 khối kèm nắp rửa điện tử WASHLET', list_price_vnd: 32233000, specs: [['Tâm xả', '305 (mm)']] }),
  page({ brand: 'TOTO', source: 'vn.toto.com', url: 'https://vn.toto.com/tlg01309bb-6365/', page_sha256: sha(3), page_title_code: 'TLG01309BB', product_code: 'TLG01309BB#PARENT', name: 'Vòi chậu gật gù nóng lạnh', list_price_vnd: 10231000,
    finishes: [{ code: 'TLG01309BB#PARENT', label: 'Trắng bóng', list_price_vnd: 10231000 }, { code: 'TLG01309BB#MBL', label: 'Đen mờ', list_price_vnd: 15590000 }] }),
  page({ brand: 'INAX', source: 'www.inax.com.vn', url: 'https://www.inax.com.vn/vi/products/toilet/bon-cau-1-khoi-ac-969vn/', site_section: 'toilet', page_sha256: sha(8), product_code: 'AC-969VN', name: 'Bồn cầu 1 khối AC-969VN', type_label: 'Bàn cầu 1 khối', list_price_vnd: 6680000 }),
]
const LEGACY = [{ id: 1, sku: 'MS885DW25#XW', b: 'toto', pr: 24175000, lp: 32233000, sp: 24175000 }, { id: 3, sku: 'TLG01309BB#MBL', b: 'toto', pr: 15590000 }, { id: 8, sku: 'AC-969VN', b: 'inax', pr: 6680000 }]
const COMMERCIAL = LEGACY.map((l) => ({ id: l.id, src: 'hita', pu: '2026-07-02T00:00:00+00:00', iu: null, slug: `legacy-${l.id}` }))

describe.skipIf(!integrationUrl || !loopback)('M2 D01 commercial reconciliation (PostgreSQL, real plan DDL, fixture catalogue)', () => {
  const dbName = `ca_m2c_${process.pid}`
  let admin, c, lock
  const q = async (sql, p = []) => (await c.query(sql, p)).rows
  const priceOf = async (code) => (await q(`select p.source, p.status, p.invalidated_reason, p.list_price::float as list, p.sale_price::float as sale, p.price::float as price from dpg_catalog.price p join dpg_catalog.sku s on s.id = p.sku_id where s.mfr_code = $1`, [code]))[0]
  const versions = async (code) => q(`select v.source, v.outcome, v.reason, v.applied, v.price::float as price, v.voucher_vnd::float as voucher from dpg_catalog.price_version v join dpg_catalog.sku s on s.id = v.sku_id where s.mfr_code = $1 order by v.source, v.observed_at`, [code])
  const voucherOf = async (code) => (await q(`select v.amount_vnd::float as amount, v.state, v.reason from dpg_catalog.voucher v join dpg_catalog.sku s on s.id = v.sku_id where s.mfr_code = $1`, [code]))[0]

  beforeAll(async () => {
    lock = await lockCluster(integrationUrl)
    admin = new pg.Client({ connectionString: integrationUrl }); await admin.connect()
    await admin.query(`create database ${dbName}`)
    const u = new URL(integrationUrl); u.pathname = `/${dbName}`
    c = new pg.Client({ connectionString: u.toString() }); await c.connect()
    await loadCommercialSchema(c)
    await runStages(c, buildBundle({ official: OFFICIAL, legacy: LEGACY, commercial: COMMERCIAL, specs: {}, images: [], capturedOn: '2026-12-02' }))
  }, 120000)
  afterAll(async () => {
    await c?.end()
    await admin?.query(`drop database if exists ${dbName} with (force)`)
    await admin?.end()
    await unlockCluster(lock)
  })

  it('reconciles in ONE batch: confirm, update, withdraw, new history rows, vouchers judged on the price that is current after the price part', async () => {
    expect(await priceOf('MS885DW25#XW')).toMatchObject({ source: 'dpg_hita', price: 24175000 })
    const r = await m2Commercial(c, pack([`V,1,500000,${EP}`, `U,3,18000000,15000000,800000,${EP}`, `C,8,${EP}`, 'N,999']))
    expect(r.patch.rejected ?? null).toBeNull() // a refusal names its reasons
    expect(r.outcome).toEqual({ confirmed: 1, updated: 1, withdrawn: 1 })
    expect(r).toMatchObject({ unlinked: 1, price_changed: 2, voucher: { valid: 2 }, patch: { status: 'applied' } })
    // confirmed: the price row is untouched, the website record confirms it
    expect(await priceOf('MS885DW25#XW')).toMatchObject({ source: 'dpg_hita', status: 'valid', price: 24175000 })
    expect(await voucherOf('MS885DW25#XW')).toEqual({ amount: 500000, state: 'valid', reason: null })
    // updated: the current price follows the website record; the old record is history
    expect(await priceOf('TLG01309BB#MBL')).toMatchObject({ source: 'dpg_manual', status: 'valid', list: 18000000, sale: 15000000, price: 15000000 })
    expect(await versions('TLG01309BB#MBL')).toEqual([
      { source: 'dpg_canonical', outcome: 'updated', reason: 'differs_from_old_price', applied: true, price: 15000000, voucher: 800000 },
      { source: 'dpg_hita', outcome: 'original', reason: 'superseded_by_website_record', applied: false, price: 15590000, voucher: null }])
    expect(await voucherOf('TLG01309BB#MBL')).toEqual({ amount: 800000, state: 'valid', reason: null })
    // withdrawn: the verified quote-only state invalidates the price (kept, never erased)
    expect(await priceOf('AC-969VN')).toMatchObject({ source: 'dpg_manual', status: 'invalidated', invalidated_reason: 'website_contact_for_quote', price: 6680000 })
    expect((await versions('AC-969VN')).map((v) => `${v.source}:${v.outcome}:${v.applied}`)).toEqual(['dpg_canonical:withdrawn:true', 'dpg_hita:original:false'])
    // one atomic batch with before-images of the changed price rows
    const batch = (await q(`select b.id::text as id, b.label from dpg_catalog.import_batch b where b.label like 'm2:voucher:latest-website%' order by b.id desc limit 1`))[0]
    expect((await q(`select table_name, op, count(*)::int n from dpg_catalog.change_log where batch_id = $1 group by 1, 2 order by 1, 2`, [batch.id]))).toEqual([
      { table_name: 'price', op: 'update', n: 2 }, { table_name: 'price_version', op: 'insert', n: 6 }, { table_name: 'voucher', op: 'insert', n: 2 }])
  })

  it('replaying the same payload changes nothing (an applied observation is skipped), and the status reports the history and the voucher states', async () => {
    const batches = (await q('select count(*)::int n from dpg_catalog.import_batch'))[0].n
    const again = await m2Commercial(c, pack([`V,1,500000,${EP}`, `U,3,18000000,15000000,800000,${EP}`, `C,8,${EP}`, 'N,999']))
    expect(again.outcome.already_applied).toBe(2)
    expect((await q('select count(*)::int n from dpg_catalog.import_batch'))[0].n).toBe(batches + (again.patch?.batch_id ? 1 : 0))
    expect(again.patch?.inserted ?? 0).toBe(0)
    const s = await m2Status(c)
    expect(s.commercial_history.filter((x) => x.source === 'dpg_canonical').map((x) => `${x.outcome}:${x.n}`).sort()).toEqual(['confirmed:1', 'updated:1', 'withdrawn:1'])
    expect(s.vouchers).toEqual([{ state: 'valid', reason: '', n: 2 }])
    expect(s.applied_patches.find((p) => p.kind === 'voucher' && p.label === 'latest-website-commercial-record')).toMatchObject({ status: 'applied', manifest_sha256: expect.stringMatching(/^[0-9a-f]{64}$/) })
  })

  it('a patch whose expected base moved is refused as a whole (STALE_BASE) and writes nothing; rollback restores the previous commercial state exactly', async () => {
    const stale = { key: { brand: 'TOTO', market: 'VN', mfr_code: 'MS885DW25#XW' }, payload: { legacy_product_id: 1,
      price: { source: 'dpg_manual', list_price: 40000000, sale_price: 30000000, price: 30000000, as_of: '2026-12-01T00:00:00.000Z', basis: 'exact', status: 'valid' }, expect: { list_price: 1, sale_price: 1, price: 1 } } }
    const staged = await stagePatch(c, { kind: 'voucher', producer: 'claude', label: 'stale', version: 't/1', rows: [stale] })
    const r = await applyPatch(c, staged.id)
    expect(r).toMatchObject({ status: 'rejected', rejected: [{ reason: 'STALE_BASE', part: 'price' }] })
    expect(await priceOf('MS885DW25#XW')).toMatchObject({ source: 'dpg_hita', price: 24175000 })
    const wrongLink = { ...stale, payload: { ...stale.payload, legacy_product_id: 3, expect: { list_price: 32233000, sale_price: 24175000, price: 24175000 } } }
    const staged2 = await stagePatch(c, { kind: 'voucher', producer: 'claude', label: 'wrong-link', version: 't/1', rows: [wrongLink] })
    expect(await applyPatch(c, staged2.id)).toMatchObject({ status: 'rejected', rejected: [{ reason: 'KEY_NOT_RESOLVED' }] }) // the SKU is not linked to that legacy product
    const rolled = await m2Rollback(c)
    expect(rolled.state).toBe('rolled_back')
    expect(await priceOf('TLG01309BB#MBL')).toMatchObject({ source: 'dpg_hita', status: 'valid', price: 15590000 })
    expect(await priceOf('AC-969VN')).toMatchObject({ source: 'dpg_hita', status: 'valid', invalidated_reason: null })
    expect((await q('select count(*)::int n from dpg_catalog.price_version'))[0].n).toBe(0)
    expect(await voucherOf('TLG01309BB#MBL')).toBeUndefined()
  })
})
