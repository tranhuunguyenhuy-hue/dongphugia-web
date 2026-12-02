// @vitest-environment node
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildBundle } from './build-import-bundle.mjs'
import { lockCluster, unlockCluster } from './cluster-lock.mjs'
import { exportGapLedger, ledgerRecord } from './gap-ledger.mjs'
import { runStages } from './import-lane.mjs'
import { loadCommercialSchema } from './load-schema.mjs'
import { m2Normalize, m2Status } from './m2-ops.mjs'
import { applyPatch, stagePatch } from './patch-engine.mjs'

const integrationUrl = process.env.CA_CANDIDATE_PG_URL || process.env.POSTGRES_SNAPSHOT_INTEGRATION_URL
const loopback = (() => { try { return ['localhost', '127.0.0.1', '::1'].includes(new URL(integrationUrl ?? '').hostname.replace(/^\[|\]$/g, '')) } catch { return false } })()
const sha = (n) => String(n).repeat(64).slice(0, 64)
const page = (o) => ({ market: 'VN', parser: 'ca-official-parser/2', specs: [], features: [], finishes: [], images: [], description_chars: 0, ...o, canonical_url: o.url })
const OFFICIAL = [
  page({ brand: 'TOTO', source: 'vn.toto.com', url: 'https://vn.toto.com/ms885dw25/', page_sha256: sha(1), page_title_code: 'MS885DW25', product_code: 'MS885DW25#XW', name: 'Bàn cầu 1 khối kèm nắp rửa điện tử WASHLET', list_price_vnd: 32233000, size: 'L722 x W386 x H546 (mm)', specs: [['Tâm xả', '305 (mm)']] }),
  page({ brand: 'TOTO', source: 'vn.toto.com', url: 'https://vn.toto.com/tlg01309bb-6365/', page_sha256: sha(3), page_title_code: 'TLG01309BB', product_code: 'TLG01309BB#PARENT', name: 'Vòi chậu gật gù nóng lạnh', list_price_vnd: 10231000,
    finishes: [{ code: 'TLG01309BB#PARENT', label: 'Trắng bóng', list_price_vnd: 10231000 }, { code: 'TLG01309BB#MBL', label: 'Đen mờ', list_price_vnd: 15590000 }, { code: 'TLG01309BB#BN', label: 'Niken', list_price_vnd: 12000000 }] }),
]
const LEGACY = [{ id: 1, sku: 'MS885DW25#XW', b: 'toto', pr: 24175000, lp: 32233000, sp: 24175000 }, { id: 3, sku: 'TLG01309BB#MBL', b: 'toto', pr: 15590000 }, { id: 4, sku: 'TLG01309BB#BN', b: 'toto', pr: 12000000 }]
const COMMERCIAL = LEGACY.map((l) => ({ id: l.id, src: 'hita', pu: '2026-07-02T00:00:00+00:00', iu: null, slug: `legacy-${l.id}` }))
const asset = (n, o = {}) => ({ source: 'dpg_cdn', rights: 'dpg_existing', role: 'photo', status: 'selected', selection_reason: 'test', kind: 'detail', sha256: sha(n), width: 1200, height: 1200, bytes: 10, has_alpha: false, verified: true, url: `https://dpg-products.b-cdn.net/test/${n}.png`, ...o })
const hero = (code, grade, n) => [
  { key: { brand: 'TOTO', mfr_code: code }, payload: asset(n, { url: `archive://r@c/m${n}.png`, kind: 'hero_master', hero_grade: grade, has_alpha: true, selection_reason: 'master' }) },
]
const derivative = (code, grade, n) => ({ key: { brand: 'TOTO', mfr_code: code }, payload: asset(n + 100, { url: `archive://r@c/d${n}.webp`, kind: 'listing_derivative', hero_grade: grade, aspect: '4:5', width: 960, height: 1200, has_alpha: true, derivative_of_url: `archive://r@c/m${n}.png`, selection_reason: 'derivative' }) })

describe.skipIf(!integrationUrl || !loopback)('M2 media gate and gap ledger (PostgreSQL, real plan DDL, fixture catalogue)', () => {
  const dbName = `ca_m2g_${process.pid}`
  let admin, c, lock
  const q = async (sql, p = []) => (await c.query(sql, p)).rows
  const apply = async (kind, label, rows) => applyPatch(c, (await stagePatch(c, { kind, producer: 'codex', label, version: 't/1', rows })).id)
  const brandOf = (s, b) => s.completeness.brands[b]
  const card = async (key) => (await exportGapLedger(c)).records.find((r) => r.card_key === key)

  beforeAll(async () => {
    lock = await lockCluster(integrationUrl)
    admin = new pg.Client({ connectionString: integrationUrl }); await admin.connect()
    await admin.query(`create database ${dbName}`)
    const u = new URL(integrationUrl); u.pathname = `/${dbName}`
    c = new pg.Client({ connectionString: u.toString() }); await c.connect()
    await loadCommercialSchema(c)
    await runStages(c, buildBundle({ official: OFFICIAL, legacy: LEGACY, commercial: COMMERCIAL, specs: {}, images: [], capturedOn: '2026-12-02' }))
    await m2Normalize(c)
  }, 120000)
  afterAll(async () => {
    await c?.end()
    await admin?.query(`drop database if exists ${dbName} with (force)`)
    await admin?.end()
    await unlockCluster(lock)
  })

  it('the media gate needs a SELECTED 4:5 hero of grade A/B/C for EVERY exact option and three distinct gallery images; grade D, a master alone and a technical drawing never count', async () => {
    const key = 'TOTO|VN|MS885DW25'
    expect((await card(key)).gates.media).toBe(false)
    expect(await apply('media_meta', 'm-master', hero('MS885DW25#XW', 'A', 1))).toMatchObject({ status: 'applied' })
    expect((await card(key)).missing.media.options_without_hero).toHaveLength(1) // a master alone is not the listing hero
    expect(await apply('media_meta', 'm-deriv', [derivative('MS885DW25#XW', 'A', 1)])).toMatchObject({ status: 'applied' })
    let r = await card(key)
    expect(r.missing.media).toMatchObject({ options_without_hero: [], gallery_images: 0, gallery_images_needed: 3 })
    expect(r.gates.media).toBe(false) // no gallery yet
    await apply('media_meta', 'm-gallery-2', [{ key: { brand: 'TOTO', mfr_code: 'MS885DW25#XW' }, payload: asset(11) }, { key: { brand: 'TOTO', mfr_code: 'MS885DW25#XW' }, payload: asset(12) }])
    await apply('media_meta', 'm-technical', [{ key: { brand: 'TOTO', mfr_code: 'MS885DW25#XW' }, payload: asset(13, { kind: 'technical_drawing', role: 'technical' }) }])
    r = await card(key)
    expect(r.missing.media).toMatchObject({ gallery_images: 2, gallery_images_needed: 1, technical_drawings: 1 }) // a drawing is not a gallery photo
    await apply('media_meta', 'm-gallery-3', [{ key: { brand: 'TOTO', mfr_code: 'MS885DW25#XW' }, payload: asset(14) }])
    expect((await card(key)).gates.media).toBe(true)
  })

  it('a multi-option Card needs a hero for each option; a temporary grade D derivative is a candidate that never passes', async () => {
    const key = 'TOTO|VN|TLG01309BB'
    const both = ['TLG01309BB#BN', 'TLG01309BB#MBL']
    for (const [i, code] of both.entries()) await apply('media_meta', `t-master-${i}`, hero(code, i === 0 ? 'B' : 'C', 20 + i))
    await apply('media_meta', 't-deriv-0', [derivative(both[0], 'B', 20)])
    const candidate = derivative(both[1], 'C', 21); candidate.payload = { ...candidate.payload, hero_grade: null, status: 'candidate', selection_reason: 'temporary_grade_d' }
    await apply('media_meta', 't-deriv-d', [candidate])
    const r = await card(key)
    expect(r.missing.media.options_without_hero).toEqual([{ option: 'TOTO|VN|TLG01309BB#MBL', temporary_grade_d: true }])
    expect(r.need).toMatchObject({ hero_options: 1 })
    await apply('media_meta', 't-deriv-1', [derivative(both[1], 'C', 21)]) // a real grade C derivative replaces the candidate on the same key
    expect((await card(key)).missing.media.options_without_hero).toEqual([])
  })

  it('every gate of the ledger equals the measured completeness, per brand; the priority puts the Cards closest to complete first and exact option keys are listed', async () => {
    const s = await m2Status(c)
    const l = await exportGapLedger(c)
    for (const g of ['identity', 'values', 'content', 'media', 'commerce', 'publish']) expect(l.records.filter((r) => r.brand === 'TOTO' && r.gates[g]).length, g).toBe(brandOf(s, 'TOTO')[g])
    expect(l.records.filter((r) => r.brand === 'TOTO' && r.technical_ready).length).toBe(brandOf(s, 'TOTO').technical_ready)
    expect(l.summary).toMatchObject({ schema: 'ca-gap-ledger/1', cards: s.completeness.total.cards, complete: s.completeness.total.complete, dictionary_version: 'dictionary/1' })
    expect(l.summary.sha256).toMatch(/^[0-9a-f]{64}$/)
    const ranked = l.records.filter((r) => r.priority)
    expect(ranked.map((r) => r.priority.rank).sort((a, b) => a - b)[0]).toBe(1)
    expect(ranked.find((r) => r.priority.rank === 1).priority.order <= ranked.find((r) => r.priority.rank === 2)?.priority.order).toBe(true) // ordered closest-to-complete first
    const toilet = l.records.find((r) => r.card_key === 'TOTO|VN|MS885DW25')
    expect(toilet.options).toEqual(['TOTO|VN|MS885DW25#XW'])
    expect(toilet.blockers).toContain('content') // no approved copy yet: named, with what the next production must supply
    expect(toilet.missing.content).toMatchObject({ status: 'none' })
    expect(ledgerRecord({ ...l.records.length && {}, brand: 'TOTO', market: 'VN', product_key: 'X', type48: null, kind: 'item', option_count: 0, values_gap: [], heroes: [], gallery_images: 0, technical_drawings: 0, candidate_images: 0, content: null, commerce: [],
      g_identity: false, g_values: false, g_content: false, g_media: false, g_commerce: false, g_publish: false }, { dictionaryVersion: 'dictionary/1' }).missing.identity).toBe('no_verified_type')
    expect((await q('select count(*)::int n from dpg_catalog.media where hero_grade is not null and kind is distinct from \'hero_master\' and kind is distinct from \'listing_derivative\''))[0].n).toBe(0)
  })
})
