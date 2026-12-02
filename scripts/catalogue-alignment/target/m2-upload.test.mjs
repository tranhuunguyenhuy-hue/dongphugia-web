// @vitest-environment node
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildBundle } from './build-import-bundle.mjs'
import { lockCluster, unlockCluster } from './cluster-lock.mjs'
import { discardUpload, runStages, validateRequest } from './import-lane.mjs'
import { ddlSlices, loadFoundationSchema } from './load-schema.mjs'
import { m2ApplyPatch } from './m2-ops.mjs'
import { PATCH_PACKAGE_SCHEMA, assertPackageShape, m2StageUpload } from './m2-upload.mjs'

const UPLOAD = 'cb7fa4fe-9bff-4482-aed6-0354ec54e846'
const goodPatch = { kind: 'content', producer: 'codex', version: 'e03/1', label: 'content-batch-1', rows: [{ key: { brand: 'TOTO', product_key: 'X' }, payload: { status: 'draft', authored_by: 'codex' } }] }

describe('M2.6 private patch package (pure)', () => {
  it('accepts a well-formed package and refuses everything else before anything is staged', () => {
    expect(assertPackageShape({ schema: PATCH_PACKAGE_SCHEMA, patches: [goodPatch] })).toBeTruthy()
    const bad = (pkg) => () => assertPackageShape(pkg)
    expect(bad(null)).toThrow('PACKAGE_SCHEMA_INVALID')
    expect(bad({ schema: 'other', patches: [goodPatch] })).toThrow('PACKAGE_SCHEMA_INVALID')
    expect(bad({ schema: PATCH_PACKAGE_SCHEMA, patches: [] })).toThrow('PACKAGE_PATCHES_INVALID')
    expect(bad({ schema: PATCH_PACKAGE_SCHEMA, patches: [{ ...goodPatch, kind: 'price' }] })).toThrow('PACKAGE_PATCH_KIND_INVALID') // no price kind exists, ever
    expect(bad({ schema: PATCH_PACKAGE_SCHEMA, patches: [{ ...goodPatch, producer: 'gpt' }] })).toThrow('PACKAGE_PATCH_PRODUCER_INVALID')
    expect(bad({ schema: PATCH_PACKAGE_SCHEMA, patches: [{ ...goodPatch, version: '' }] })).toThrow('PACKAGE_PATCH_NAME_INVALID')
    expect(bad({ schema: PATCH_PACKAGE_SCHEMA, patches: [{ ...goodPatch, rows: [] }] })).toThrow('PACKAGE_PATCH_ROWS_INVALID')
    expect(bad({ schema: PATCH_PACKAGE_SCHEMA, patches: [{ ...goodPatch, rows: [{ key: {}, payload: [] }] }] })).toThrow('PACKAGE_PATCH_ROWS_INVALID')
  })
  it('the lane request pins the upload and its sha256 for m2-stage-upload', () => {
    expect(validateRequest({ operation: 'm2-stage-upload' })).toBe('UPLOAD_ID_INVALID')
    expect(validateRequest({ operation: 'm2-stage-upload', uploadId: UPLOAD })).toBe('BUNDLE_SHA256_REQUIRED')
    expect(validateRequest({ operation: 'm2-stage-upload', uploadId: UPLOAD, bundleSha256: 'a'.repeat(64) })).toBeNull()
  })
})

const integrationUrl = process.env.CA_CANDIDATE_PG_URL || process.env.POSTGRES_SNAPSHOT_INTEGRATION_URL
const loopback = (() => { try { return ['localhost', '127.0.0.1', '::1'].includes(new URL(integrationUrl ?? '').hostname.replace(/^\[|\]$/g, '')) } catch { return false } })()
const sha = (n) => String(n).repeat(64).slice(0, 64)
const page = (o) => ({ market: 'VN', parser: 'ca-official-parser/2', specs: [], features: [], finishes: [], images: [], description_chars: 0, ...o, canonical_url: o.url })
const OFFICIAL = [page({ brand: 'TOTO', source: 'vn.toto.com', url: 'https://vn.toto.com/ms885dw25/', page_sha256: sha(1), page_title_code: 'MS885DW25', product_code: 'MS885DW25#XW', name: 'Bàn cầu 1 khối kèm nắp rửa điện tử WASHLET', list_price_vnd: 32233000, specs: [['Tâm xả', '305 (mm)']] })]
const LEGACY = [{ id: 1, sku: 'MS885DW25#XW', b: 'toto', pr: 24175000, lp: 32233000, sp: 24175000 }]
const COMMERCIAL = LEGACY.map((l) => ({ id: l.id, src: 'hita', pu: '2026-07-02T00:00:00+00:00', iu: null, slug: `legacy-${l.id}` }))

describe.skipIf(!integrationUrl || !loopback)('M2.6 stage a private package from the Admin upload (PostgreSQL, real plan DDL)', () => {
  const dbName = `ca_m2u_${process.pid}`
  let admin, c, lock, productKey
  const q = async (sql, p = []) => (await c.query(sql, p)).rows
  const upload = async (pkg, size = 300) => {
    const gz = gzipSync(JSON.stringify(pkg))
    const b64 = gz.toString('base64'); const total = Math.ceil(b64.length / size)
    await q('delete from dpg_catalog.import_stage where upload_id = $1', [UPLOAD])
    for (let i = 0; i < total; i++) await q('insert into dpg_catalog.import_stage(upload_id, seq, total, payload) values ($1,$2,$3,$4)', [UPLOAD, i, total, b64.slice(i * size, (i + 1) * size)])
    return createHash('sha256').update(gz).digest('hex')
  }
  const content = () => ({ kind: 'content', producer: 'codex', version: 'e03/1', label: 'content-batch-1', rows: [{ key: { brand: 'TOTO', product_key: productKey }, payload: {
    title: 'Bàn cầu 1 khối TOTO MS885DW25', short_description: 'Bàn cầu một khối kèm nắp rửa điện tử WASHLET, xả xoáy Tornado tiết kiệm nước.', long_description: 'Bàn cầu một khối TOTO MS885DW25 kèm nắp rửa điện tử WASHLET. Thân sứ phủ men CeFiONtect chống bám bẩn, hệ thống xả xoáy Tornado mạnh và êm, dễ vệ sinh. Kích thước gọn gàng, phù hợp phòng tắm hiện đại.',
    seo_title: 'Bàn cầu 1 khối TOTO MS885DW25 WASHLET', seo_description: 'Bàn cầu 1 khối TOTO MS885DW25 nắp rửa điện tử WASHLET, xả xoáy Tornado, men CeFiONtect chống bám bẩn, chính hãng.', status: 'approved', authored_by: 'codex' } }] })

  beforeAll(async () => {
    lock = await lockCluster(integrationUrl)
    admin = new pg.Client({ connectionString: integrationUrl }); await admin.connect()
    await admin.query(`create database ${dbName}`)
    const u = new URL(integrationUrl); u.pathname = `/${dbName}`
    c = new pg.Client({ connectionString: u.toString() }); await c.connect()
    await loadFoundationSchema(c)
    await c.query(ddlSlices('test-ca-m1-admin', ['001-create-stage.sql']).join('\n').replaceAll('dpg_catalog_rw', 'public').replaceAll('dpg_catalog_ro', 'public')) // the Admin upload chunk store
    await runStages(c, buildBundle({ official: OFFICIAL, legacy: LEGACY, commercial: COMMERCIAL, specs: {}, images: [], capturedOn: '2026-12-02' }))
    productKey = (await q(`select product_key from dpg_catalog.product where brand = 'TOTO' limit 1`))[0].product_key
  }, 120000)
  afterAll(async () => {
    await c?.end()
    await admin?.query(`drop database if exists ${dbName} with (force)`)
    await admin?.end()
    await unlockCluster(lock)
  })

  it('stages every patch of the package under the pinned sha256, changes nothing, and the patch is then applied by id', async () => {
    const pinned = await upload({ schema: PATCH_PACKAGE_SCHEMA, patches: [content()] })
    const r = await m2StageUpload(c, { uploadId: UPLOAD, bundleSha256: pinned })
    expect(r.package_sha256).toBe(pinned)
    expect(r.patches).toHaveLength(1)
    expect(r.patches[0]).toMatchObject({ kind: 'content', producer: 'codex', rows: 1, existing: false, status: 'staged' })
    expect((await q('select count(*)::int n from dpg_catalog.content'))[0].n).toBe(0) // staging alone writes nothing into the catalogue
    const applied = await m2ApplyPatch(c, r.patches[0].patch_id)
    expect(applied).toMatchObject({ status: 'applied', inserted: 1 })
    expect((await q(`select status, authored_by from dpg_catalog.content`))[0]).toEqual({ status: 'approved', authored_by: 'codex' })
  })

  it('staging the same package again returns the same patch (nothing duplicated)', async () => {
    const pinned = await upload({ schema: PATCH_PACKAGE_SCHEMA, patches: [content()] })
    const again = await m2StageUpload(c, { uploadId: UPLOAD, bundleSha256: pinned })
    expect(again.patches[0]).toMatchObject({ existing: true, status: 'applied' })
    expect((await q('select count(*)::int n from dpg_catalog.patch'))[0].n).toBe(1)
  })

  it('refuses a wrong sha256, a missing or incomplete upload and a malformed package; the chunks can then be discarded', async () => {
    const pinned = await upload({ schema: PATCH_PACKAGE_SCHEMA, patches: [content()] })
    await expect(m2StageUpload(c, { uploadId: UPLOAD, bundleSha256: '0'.repeat(64) })).rejects.toThrow('BUNDLE_SHA256_MISMATCH')
    await expect(m2StageUpload(c, { uploadId: '11111111-1111-4111-8111-111111111111', bundleSha256: pinned })).rejects.toThrow('UPLOAD_NOT_FOUND')
    await q('delete from dpg_catalog.import_stage where upload_id = $1 and seq = 1', [UPLOAD])
    await expect(m2StageUpload(c, { uploadId: UPLOAD, bundleSha256: pinned })).rejects.toThrow('UPLOAD_INCOMPLETE')
    const wrong = await upload({ schema: 'dpg-ca-import/1', official: [] })
    await expect(m2StageUpload(c, { uploadId: UPLOAD, bundleSha256: wrong })).rejects.toThrow('PACKAGE_SCHEMA_INVALID')
    const priceKind = await upload({ schema: PATCH_PACKAGE_SCHEMA, patches: [{ ...content(), kind: 'price' }] })
    await expect(m2StageUpload(c, { uploadId: UPLOAD, bundleSha256: priceKind })).rejects.toThrow('PACKAGE_PATCH_KIND_INVALID')
    expect((await discardUpload(c, UPLOAD)).deleted).toBeGreaterThan(0)
  })
})
