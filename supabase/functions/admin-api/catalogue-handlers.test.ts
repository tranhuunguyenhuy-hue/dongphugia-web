// @vitest-environment node
import { gzipSync } from 'node:zlib'
import { Client, Pool } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { lockCluster, unlockCluster } from '../../../scripts/catalogue-alignment/target/cluster-lock.mjs'
import { buildBundle } from '../../../scripts/catalogue-alignment/target/build-import-bundle.mjs'
import { ddlSlices } from '../../../scripts/catalogue-alignment/target/load-schema.mjs'
import { ApiError, type Context, type Db } from './core.ts'
import { IMAGE_SLICES, createEligibility, dispatchCatalogue, discardUpload, listEligibility, listExactOptions, listExceptions, revokeEligibility, rollbackLatest, runStage, setExceptionState, summary, uploadChunk } from './catalogue-handlers.ts'

// Catalogue Admin API against a real PostgreSQL with the REAL plan DDL (test-ca-m1-catalogue + test-ca-m1-admin, role names renamed per run):
// the API role has NO standing access to dpg_catalog and elevates only with SET LOCAL ROLE inside a catalogue transaction, exactly as on TEST.
// Skipped unless POSTGRES_SNAPSHOT_INTEGRATION_URL (or CA_CANDIDATE_PG_URL) points at a loopback server.
const integrationUrl = process.env.CA_CANDIDATE_PG_URL || process.env.POSTGRES_SNAPSHOT_INTEGRATION_URL
const loopback = (() => { try { return ['localhost', '127.0.0.1', '::1'].includes(new URL(integrationUrl ?? '').hostname.replace(/^\[|\]$/g, '')) } catch { return false } })()

const sha = (n: string | number) => String(n).repeat(64).slice(0, 64)
const page = (o: Record<string, unknown>) => ({ market: 'VN', parser: 'ca-official-parser/2', specs: [], features: [], finishes: [], images: [], description_chars: 0, ...o, canonical_url: o.url })
const OFFICIAL = [
  page({ brand: 'TOTO', source: 'vn.toto.com', url: 'https://vn.toto.com/ms885dw25/', page_sha256: sha(1), page_title_code: 'MS885DW25', product_code: 'MS885DW25#XW', name: 'Bàn cầu 1 khối kèm nắp rửa điện tử WASHLET', list_price_vnd: 32233000, specs: [['Tâm xả', '305 (mm)'], ['Kích thước', 'L701 x W387 x H645 (mm)']], images: ['https://vn.toto.com/a.png'] }),
  page({ brand: 'TOTO', source: 'vn.toto.com', url: 'https://vn.toto.com/tlg01309bb-6365/', page_sha256: sha(3), page_title_code: 'TLG01309BB', product_code: 'TLG01309BB#PARENT', name: 'Vòi chậu gật gù nóng lạnh', list_price_vnd: 10231000,
    finishes: [{ code: 'TLG01309BB#PARENT', label: 'Trắng bóng', list_price_vnd: 10231000 }, { code: 'TLG01309BB#MBL', label: 'Đen mờ', list_price_vnd: 15590000, image: 'https://vn.toto.com/b.jpg' }] }),
  page({ brand: 'INAX', source: 'www.inax.com.vn', url: 'https://www.inax.com.vn/vi/products/toilet/bon-cau-1-khoi-ac-969vn/', site_section: 'toilet', page_sha256: sha(8), product_code: 'AC-969VN', name: 'Bồn cầu 1 khối AC-969VN', type_label: 'Bàn cầu 1 khối', list_price_vnd: 6680000, specs: [['Tâm xả', '305 (mm)']], images: ['https://www.inax.com.vn/AC-969VN.png'] }),
  page({ brand: 'INAX', source: 'www.inax.com.vn', url: 'https://www.inax.com.vn/vi/products/basin/syn-al-2094v/', site_section: 'basin', page_sha256: sha('a'), product_code: 'AL-2094V(EC/FC)', name: 'Chậu rửa đặt bàn AL-2094V', type_label: 'Chậu rửa đặt bàn', size: '500 x 400 mm', list_price_vnd: 1 }),
]
const LEGACY = [{ id: 1, sku: 'MS885DW25#XW', b: 'toto', pr: 24175000, lp: 32233000, sp: 24175000 }, { id: 3, sku: 'TLG01309BB#MBL', b: 'toto', pr: 15590000 }, { id: 5, sku: 'AC-969VN/BW1', b: 'inax', pr: 5210000 }]
const COMMERCIAL = LEGACY.map((l) => ({ id: l.id, src: 'hita', pu: '2026-07-02T00:00:00+00:00', iu: null, slug: `legacy-${l.id}` }))
const IMAGES = [[1, '~p/ms885dw25-avt.jpg', 'main', 0, ''], [1, '~p/ms885dw25-htt-1.jpg', 'gallery', 1, ''], [5, '~p/ac-969vn-avt.jpg', 'main', 0, '']]
const bundle = () => buildBundle({ official: OFFICIAL, legacy: LEGACY, commercial: COMMERCIAL, specs: {}, images: IMAGES, capturedOn: '2026-12-02' })

describe.skipIf(!integrationUrl || !loopback)('catalogue admin API (PostgreSQL, SET-only elevation, real plan DDL)', () => {
  const tag = `${process.pid}`
  const dbName = `ca_h_${tag}`, rw = `ca_h_rw_${tag}`, ro = `ca_h_ro_${tag}`, api = `ca_h_api_${tag}`, sess = `ca_h_sess_${tag}`
  let admin: Client, owner: Client, pool: Pool, lock: Client
  const db: Db = {
    query: async (text, params = []) => (await pool.query(text, params as unknown[])).rows,
    transaction: async (fn) => {
      const client = await pool.connect()
      const tx: Db = { query: async (text, params = []) => (await client.query(text, params as unknown[])).rows, transaction: async () => { throw new Error('nested') } }
      try { await client.query('begin'); const out = await fn(tx); await client.query('commit'); return out }
      catch (error) { await client.query('rollback').catch(() => undefined); throw error } finally { client.release() }
    },
  }
  const deps = { db, catalogueRole: rw }
  const ctx = (role: 'admin' | 'sale' | 'sale_manager' = 'admin'): Context => ({ request_id: 'req-1', ip: '10.0.0.1', session: { sessionId: 1, userId: 1, email: 'owner@example.test', name: 'owner', role } })
  const code = async (p: Promise<unknown>) => { try { await p; return 'OK' } catch (e) { return e instanceof ApiError ? e.code : `ERR:${(e as Error).message}` } }
  const body = (value: unknown) => JSON.stringify(value)
  const q = async (sql: string, p: unknown[] = []) => (await owner.query(sql, p)).rows
  const data = <T>(r: { body: unknown }) => (r.body as { data: T }).data
  const UPLOAD = '11111111-2222-4333-8444-555555555555'
  const gz = (b: unknown) => gzipSync(Buffer.from(JSON.stringify(b))).toString('base64')
  const upload = async (id: string, b64: string, size = 400) => {
    const total = Math.ceil(b64.length / size)
    for (let i = 0; i < total; i++) await uploadChunk(deps, ctx(), body({ upload_id: id, seq: i, total, payload: b64.slice(i * size, (i + 1) * size) }))
    return total
  }

  beforeAll(async () => {
    lock = await lockCluster(integrationUrl)
    admin = new Client({ connectionString: integrationUrl }); await admin.connect()
    for (const r of [rw, ro, api, sess]) await admin.query(`drop role if exists ${r}`).catch(() => undefined)
    await admin.query(`create database ${dbName}`)
    const url = new URL(integrationUrl!); url.pathname = `/${dbName}`
    owner = new Client({ connectionString: url.toString() }); await owner.connect()
    await owner.query(`create schema dpg_app;
      create table dpg_app.audit_logs(id bigserial primary key, user_id int, action text, entity_type text, entity_id int, old_value jsonb, new_value jsonb, ip_address varchar(45), created_at timestamptz default now());
      create role ${api} nologin nosuperuser; grant usage on schema dpg_app to ${api}; grant select, insert on dpg_app.audit_logs to ${api}; grant usage on sequence dpg_app.audit_logs_id_seq to ${api};
      create role ${sess} login nosuperuser; grant ${api} to ${sess} with set true, inherit true;`)
    const rename = (sql: string) => sql.replaceAll('dpg_catalog_rw', rw).replaceAll('dpg_catalog_ro', ro).replaceAll('to postgres with', `to ${sess} with`)
    for (const slice of [...ddlSlices(), ...ddlSlices('test-ca-m1-admin', ['001-create-stage.sql', '002-grant-admin-set.sql'])]) await owner.query(rename(slice))
    const apiUrl = new URL(url); apiUrl.username = sess
    pool = new Pool({ connectionString: apiUrl.toString(), options: `-c role=${api}`, max: 4 }) // the same startup-option role switch the Edge Function uses
  }, 120000)
  afterAll(async () => {
    await pool?.end()
    await owner?.end()
    await admin?.query(`drop database if exists ${dbName} with (force)`)
    for (const r of [rw, ro, api, sess]) await admin?.query(`drop role if exists ${r}`).catch(() => undefined)
    await admin?.end()
    await unlockCluster(lock)
  })

  it('the API role has no standing access to dpg_catalog and the login role cannot inherit it: only SET LOCAL ROLE inside a catalogue transaction works', async () => {
    await expect(pool.query('select count(*) from dpg_catalog.sku')).rejects.toThrow(/permission denied/)
    await expect(pool.query('select count(*) from dpg_catalog.import_stage')).rejects.toThrow(/permission denied/)
    expect(await code(summary(deps, ctx()))).toBe('OK')
  })

  it('RBAC: no session -> 401, other staff roles -> 403, admin -> allowed; every route needs the right permission', async () => {
    const anon: Context = { request_id: 'r', ip: '1.1.1.1' }
    expect(await code(summary(deps, anon))).toBe('UNAUTHENTICATED')
    for (const role of ['sale', 'sale_manager'] as const) {
      expect(await code(summary(deps, ctx(role)))).toBe('FORBIDDEN')
      expect(await code(runStage(deps, ctx(role), body({ stage: 'media-selection' })))).toBe('FORBIDDEN')
      expect(await code(createEligibility(deps, ctx(role), body({})))).toBe('FORBIDDEN')
    }
    expect(dispatchCatalogue(deps, ctx(), 'GET', '/products', new URLSearchParams(), '')).toBeUndefined()
    expect(dispatchCatalogue(deps, ctx(), 'DELETE', '/catalogue/summary', new URLSearchParams(), '')).toBeUndefined()
  })

  it('chunked upload: validated chunks, idempotent per (upload, seq); an incomplete or foreign upload cannot run', async () => {
    const b64 = gz(bundle())
    const total = await upload(UPLOAD, b64)
    expect(total).toBeGreaterThan(2)
    expect(await q('select count(*)::int n from dpg_catalog.import_stage where upload_id = $1', [UPLOAD])).toEqual([{ n: total }])
    await upload(UPLOAD, b64) // same chunks again: replaced, not duplicated
    expect(await q('select count(*)::int n from dpg_catalog.import_stage where upload_id = $1', [UPLOAD])).toEqual([{ n: total }])
    // validation
    expect(await code(uploadChunk(deps, ctx(), body({ upload_id: 'nope', seq: 0, total: 1, payload: 'AAAA' })))).toBe('VALIDATION_FAILED')
    expect(await code(uploadChunk(deps, ctx(), body({ upload_id: UPLOAD, seq: 3, total: 2, payload: 'AAAA' })))).toBe('VALIDATION_FAILED')
    expect(await code(uploadChunk(deps, ctx(), body({ upload_id: UPLOAD, seq: 0, total: 2, payload: 'AAA' })))).toBe('VALIDATION_FAILED') // a non-final chunk must be whole base64 quanta
    expect(await code(uploadChunk(deps, ctx(), body({ upload_id: UPLOAD, seq: 0, total: 2, payload: 'not base64!' })))).toBe('VALIDATION_FAILED')
    expect(await code(uploadChunk(deps, ctx(), body({ upload_id: UPLOAD, seq: 0, total: 2, payload: 'A'.repeat(600001) })))).toBe('VALIDATION_FAILED')
    expect(await code(runStage(deps, ctx(), body({ stage: 'official-toto', upload_id: '99999999-2222-4333-8444-555555555555' })))).toBe('UPLOAD_NOT_FOUND')
    const half = '22222222-2222-4333-8444-555555555555'
    await uploadChunk(deps, ctx(), body({ upload_id: half, seq: 0, total: 2, payload: b64.slice(0, 400) }))
    expect(await code(runStage(deps, ctx(), body({ stage: 'official-toto', upload_id: half })))).toBe('UPLOAD_INCOMPLETE')
    const junk = '33333333-2222-4333-8444-555555555555'
    await uploadChunk(deps, ctx(), body({ upload_id: junk, seq: 0, total: 1, payload: Buffer.from('not a gzip bundle').toString('base64') }))
    expect(await code(runStage(deps, ctx(), body({ stage: 'official-toto', upload_id: junk })))).toBe('BUNDLE_INVALID')
    const wrong = '44444444-2222-4333-8444-555555555555'
    await uploadChunk(deps, ctx(), body({ upload_id: wrong, seq: 0, total: 1, payload: gz({ schema: 'other/1' }) }))
    expect(await code(runStage(deps, ctx(), body({ stage: 'official-toto', upload_id: wrong })))).toBe('BUNDLE_INVALID')
    expect(data<{ deleted: number }>(await discardUpload(deps, ctx(), body({ upload_id: half }))).deleted).toBe(1)
  })

  it('runs every stage through the shared importer as dpg_catalog_rw; a re-run changes nothing and leaves no empty batch; audit rows are written as the API role', async () => {
    const run = async (input: Record<string, unknown>) => data<{ batch_id: string | null; changes: number }>(await runStage(deps, ctx(), body({ upload_id: UPLOAD, ...input })))
    const t = await run({ stage: 'official-toto' })
    expect(t.batch_id).not.toBeNull(); expect(t.changes).toBeGreaterThan(0)
    expect((await run({ stage: 'official-inax' })).changes).toBeGreaterThan(0)
    expect((await run({ stage: 'legacy-merge' })).changes).toBeGreaterThan(0)
    for (let i = 0; i < IMAGE_SLICES; i++) await run({ stage: 'dpg-images', slice: i })
    expect((await run({ stage: 'media-selection' })).changes).toBeGreaterThan(0)
    // identity and data checks straight from the catalogue
    expect(await q(`select count(*)::int n from dpg_catalog.product`)).toEqual([{ n: 4 }])
    expect((await q(`select mfr_code, status from dpg_catalog.sku order by mfr_code collate "C"`)).map((r) => `${r.mfr_code}:${r.status}`)).toEqual(['AC-969VN:active', 'AL-2094V(EC/FC):held', 'MS885DW25#XW:active', 'TLG01309BB#MBL:active'])
    expect((await q(`select count(*)::int n from dpg_catalog.source_document where captured_on = '2026-12-02'`))[0].n).toBe(4)
    expect((await q(`select count(*)::int n from dpg_catalog.price where status = 'valid'`))[0].n).toBe(3)
    const sel = await q(`select s.mfr_code, m.selection_reason from dpg_catalog.media m join dpg_catalog.sku s on s.id = m.sku_id or (m.sku_id is null and s.product_id = m.product_id) where m.status = 'selected' order by s.mfr_code collate "C"`)
    expect(sel).toEqual([{ mfr_code: 'AC-969VN', selection_reason: 'manufacturer_card_photo' }, { mfr_code: 'MS885DW25#XW', selection_reason: 'manufacturer_card_photo' }, { mfr_code: 'TLG01309BB#MBL', selection_reason: 'manufacturer_option_image' }])
    expect((await q(`select count(*)::int n from dpg_catalog.media where selection_reason = 'showroom_hold_for_review'`))[0].n).toBe(1)
    // idempotent re-run: no change, and the empty batch row does not survive
    const before = (await q('select count(*)::int n from dpg_catalog.import_batch'))[0].n
    for (const input of [{ stage: 'official-toto' }, { stage: 'official-inax' }, { stage: 'legacy-merge' }, { stage: 'media-selection' }]) expect(await run(input)).toMatchObject({ batch_id: null, changes: 0 })
    expect((await q('select count(*)::int n from dpg_catalog.import_batch'))[0].n).toBe(before)
    // audit rows exist (written after switching back to the API role) and no stage ran without a session
    expect((await q(`select count(*)::int n from dpg_app.audit_logs where action = 'catalogue_batch.run'`))[0].n).toBeGreaterThanOrEqual(4)
    expect(await code(runStage(deps, ctx(), body({ stage: 'dpg-images' })))).toBe('VALIDATION_FAILED') // slice required
    expect(await code(runStage(deps, ctx(), body({ stage: 'official-toto' })))).toBe('VALIDATION_FAILED') // upload required
  })

  it('summary reports readiness, eligibility, exceptions, prices, media selection and batches', async () => {
    const s = data<{ readiness: { brand: string; cards: number }[]; eligibility: Record<string, number>; exceptions: { kind: string; n: number }[]; prices: { status: string; n: number }[]; batches: { id: string }[]; media: { reason: string }[] }>(await summary(deps, ctx()))
    const cards = (brand: string) => s.readiness.filter((r) => r.brand === brand).reduce((n, r) => n + Number(r.cards), 0)
    expect([cards('TOTO'), cards('INAX')]).toEqual([2, 2])
    expect(s.eligibility.can_list).toBeGreaterThanOrEqual(1)
    expect(s.exceptions.map((e) => e.kind)).toEqual(expect.arrayContaining(['ambiguous_code']))
    expect(s.prices).toEqual([{ status: 'valid', n: 3 }])
    expect(s.media.map((m) => m.reason)).toEqual(expect.arrayContaining(['manufacturer_card_photo', 'manufacturer_option_image', 'showroom_hold_for_review']))
    expect(s.batches.length).toBeGreaterThanOrEqual(5)
  })

  it('reads exact options and held detail within the catalogue role, including brand and suffix', async () => {
    const params = (brand: string, code: string) => new URLSearchParams({ brand, code })
    const call = (brand: string, code: string) => listExactOptions(deps, ctx(), params(brand, code))
    const exact = data<{ items: Record<string, unknown>[]; held_code: boolean }>(await call('TOTO', ' tlg01309bb #mbl '))
    expect(exact.items).toHaveLength(1)
    expect(exact.items[0]).toMatchObject({ mfr_code: 'TLG01309BB#MBL', option_label: 'Đen mờ', priced: true })
    expect(exact.held_code).toBe(false)
    expect(data<{ items: unknown[] }>(await call('TOTO', 'TLG01309BB#PARENT')).items).toEqual([])
    expect(data<{ items: unknown[] }>(await call('INAX', 'TLG01309BB#MBL')).items).toEqual([])
    expect(data<{ items: unknown[] }>(await call('INAX', 'SYNTHETIC@401(chân chậu)')).items).toEqual([])
    const held = data<{ items: Record<string, unknown>[] }>(await call('INAX', 'AL-2094V(EC/FC)'))
    expect(held.items[0]).toMatchObject({ identity_blocked: true, can_list: false })
    for (const role of ['sale', 'sale_manager'] as const) {
      expect(await code(listExactOptions(deps, ctx(role), params('TOTO', 'TLG01309BB#MBL')))).toBe('FORBIDDEN')
    }
    expect(await code(listExactOptions(deps, { request_id: 'r', ip: '' }, params('TOTO', 'TLG01309BB#MBL')))).toBe('UNAUTHENTICATED')
  })

  it('exceptions: list with filters, change state with an audit row; unknown id -> 404', async () => {
    const l = data<{ items: { id: number; kind: string; state: string; revision: string }[]; total: number }>(await listExceptions(deps, ctx(), new URLSearchParams({ kind: 'ambiguous_code' })))
    expect(l.total).toBe(1); expect(l.items[0].state).toBe('open')
    const id = Number(l.items[0].id)
    const revision = l.items[0].revision
    const accepted = data<{ state: string; revision: string }>(await setExceptionState(deps, ctx(), body({ id, state: 'accepted', expected_revision: revision })))
    expect(accepted).toMatchObject({ state: 'accepted' })
    expect(accepted.revision).not.toBe(revision)
    expect(await code(setExceptionState(deps, ctx(), body({ id, state: 'resolved', expected_revision: revision })))).toBe('VERSION_CONFLICT')
    expect(await code(setExceptionState(deps, ctx(), body({ id, state: 'accepted', expected_revision: accepted.revision })))).toBe('OK')
    expect(await code(setExceptionState(deps, ctx(), body({ id, state: 'resolved' })))).toBe('VALIDATION_FAILED')
    expect(await code(setExceptionState(deps, ctx(), body({ id, state: 'invalid', expected_revision: accepted.revision })))).toBe('VALIDATION_FAILED')
    expect(data<{ total: number }>(await listExceptions(deps, ctx(), new URLSearchParams({ state: 'open', kind: 'ambiguous_code' }))).total).toBe(0)
    expect(await code(setExceptionState(deps, ctx(), body({ id: 999999, state: 'resolved', expected_revision: accepted.revision })))).toBe('NOT_FOUND')
    expect(await code(listExceptions(deps, ctx(), new URLSearchParams({ state: 'weird' })))).toBe('VALIDATION_FAILED')
    expect((await q(`select count(*)::int n from dpg_app.audit_logs where action = 'catalogue_exception.state'`))[0].n).toBe(1)
  })

  it('CA-D12 exception: recorded for an active sku with evidence, never for an identity-blocked sku, revocable; public contract follows it', async () => {
    const skuId = Number((await q(`select id from dpg_catalog.sku where mfr_code = 'TLG01309BB#MBL'`))[0].id)
    const held = Number((await q(`select id from dpg_catalog.sku where mfr_code = 'AL-2094V(EC/FC)'`))[0].id)
    const input = { sku_id: skuId, permits: ['list', 'quote'], reason: 'controlled exception for the pilot', evidence_url: 'https://example.invalid/evidence' }
    expect(await code(createEligibility(deps, ctx(), body({ ...input, sku_id: held })))).toBe('IDENTITY_BLOCKED')
    expect(await code(createEligibility(deps, ctx(), body({ ...input, permits: ['publish'] })))).toBe('VALIDATION_FAILED')
    expect(await code(createEligibility(deps, ctx(), body({ ...input, evidence_url: 'http://insecure.example' })))).toBe('VALIDATION_FAILED')
    expect(await code(createEligibility(deps, ctx(), body({ ...input, sku_id: 99999999 })))).toBe('NOT_FOUND')
    const created = data<{ id: number; status: string }>(await createEligibility(deps, ctx(), body(input)))
    expect(created.status).toBe('active')
    expect((await q(`select reviewer, claims_manufacturer_verification from dpg_catalog.eligibility_exception where id = $1`, [created.id]))[0]).toEqual({ reviewer: 'owner@example.test', claims_manufacturer_verification: false })
    expect((await q(`select can_list, can_quote, can_buy, via_exception from dpg_catalog.sku_eligibility where sku_id = $1`, [skuId]))[0]).toMatchObject({ can_list: true, can_quote: true, can_buy: false, via_exception: true })
    expect(data<{ items: { id: number }[] }>(await listEligibility(deps, ctx())).items.length).toBe(1)
    await revokeEligibility(deps, ctx(), body({ id: created.id }))
    expect(await code(revokeEligibility(deps, ctx(), body({ id: created.id })))).toBe('NOT_FOUND')
    expect((await q(`select can_list from dpg_catalog.sku_eligibility where sku_id = $1`, [skuId]))[0].can_list).toBe(false)
  })

  it('rollback: only the latest applied batch; the importer restores it exactly; audited', async () => {
    const latest = Number((await q(`select max(id) id from dpg_catalog.import_batch where state = 'applied'`))[0].id)
    const older = Number((await q(`select min(id) id from dpg_catalog.import_batch where state = 'applied'`))[0].id)
    expect(await code(rollbackLatest(deps, ctx(), body({ batch_id: older })))).toBe('NOT_LATEST_BATCH')
    const selectedBefore = (await q(`select count(*)::int n from dpg_catalog.media where status = 'selected'`))[0].n
    expect(selectedBefore).toBeGreaterThan(0)
    expect(data<{ state: string }>(await rollbackLatest(deps, ctx(), body({ batch_id: latest }))).state).toBe('rolled_back') // the media selection batch
    expect((await q(`select count(*)::int n from dpg_catalog.media where status = 'selected'`))[0].n).toBe(0)
    expect((await q(`select state from dpg_catalog.import_batch where id = $1`, [latest]))[0].state).toBe('rolled_back')
    expect((await q(`select count(*)::int n from dpg_app.audit_logs where action = 'catalogue_batch.rollback'`))[0].n).toBe(1)
    // and the selection can be run again afterwards
    expect(data<{ changes: number }>(await runStage(deps, ctx(), body({ stage: 'media-selection' }))).changes).toBeGreaterThan(0)
  })
})
