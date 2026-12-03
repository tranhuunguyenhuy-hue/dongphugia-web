// @vitest-environment node
import { createHash } from 'node:crypto'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildBundle } from './build-import-bundle.mjs'
import { lockCluster, unlockCluster } from './cluster-lock.mjs'
import { runStages } from './import-lane.mjs'
import { loadFoundationSchema } from './load-schema.mjs'
import { ALT_KEY_PREFIXES, MAX_OBJECT_BYTES, MEDIA_CDN_HOST, checkObject, deliveryUrlOf, extOfUrl, locateObject, m2MediaStorage, objectKey, storageRefOf, storageRow } from './m2-media-storage.mjs'
import { m2Rollback, m2Status } from './m2-ops.mjs'
import { applyPatch, stagePatch } from './patch-engine.mjs'
import { isStagingMediaHost } from '../../../apps/public/src/runtime/staging-media-host'
import { buildUploadSet, judgeFile, parseArchiveRef, selectDeliverables, verifyCdn } from '../handoff/build-media-upload-set.mjs'

const sha = (buf) => createHash('sha256').update(buf).digest('hex')
const bytesOf = (text) => Buffer.from(text)
const SHA_A = 'a'.repeat(64)

// A fake CDN: a Map of key -> { body, type }, behind the same fetch contract the lane uses (redirects refused, headers, status).
const cdn = (objects, { redirect = false, boom = false } = {}) => async (url) => {
  if (boom) throw new Error('network')
  const key = new URL(url).pathname.slice(1)
  if (new URL(url).host !== MEDIA_CDN_HOST) return new Response('wrong host', { status: 400 })
  if (redirect) throw new TypeError('redirect mode is set to error')
  const o = objects.get(key)
  if (!o) return new Response('<html>404</html>', { status: 404, headers: { 'content-type': 'text/html' } })
  return new Response(o.body, { status: 200, headers: { 'content-type': o.type, 'content-length': String(o.body.length) } })
}

describe('keys, references and the CDN check (pure)', () => {
  it('the object key is content addressed and the delivery URL is derived from the configured host', () => {
    expect(objectKey(SHA_A, 'webp')).toBe(`public/catalogue/v1/aa/${SHA_A}.webp`)
    expect(storageRefOf(objectKey(SHA_A, 'png'))).toBe(`bunny:dpg-media-staging:public/catalogue/v1/aa/${SHA_A}.png`)
    expect(deliveryUrlOf(objectKey(SHA_A, 'jpg'))).toBe(`https://dpg-media-staging.b-cdn.net/public/catalogue/v1/aa/${SHA_A}.jpg`)
    expect(() => objectKey('abc', 'webp')).toThrow('MEDIA_SHA256_INVALID')
    expect(() => objectKey(SHA_A, 'gif')).toThrow('MEDIA_EXTENSION_UNSUPPORTED')
    expect(() => objectKey(SHA_A.toUpperCase(), 'webp')).toThrow('MEDIA_SHA256_INVALID')
  })
  it('the REAL host guard of the Public runtime accepts the delivery host only on the isolated staging Preview and never on Production', () => {
    const u = new URL(deliveryUrlOf(objectKey(SHA_A, 'webp')))
    expect([u.protocol, u.search, u.hash, u.username, u.password]).toEqual(['https:', '', '', '', '']) // the shape safeImage() of the Public catalogue requires
    const saved = { ...process.env }
    try {
      Object.assign(process.env, { APP_ENV: 'staging', PREVIEW_MEDIA_TARGET_ISOLATED: 'true', BUNNY_CDN_HOSTNAME: MEDIA_CDN_HOST })
      expect(isStagingMediaHost(u.hostname)).toBe(true)
      process.env.APP_ENV = 'production'
      expect(isStagingMediaHost(u.hostname)).toBe(false) // Production does not widen: a Production display needs its own, approved host policy
      Object.assign(process.env, { APP_ENV: 'staging', PREVIEW_MEDIA_TARGET_ISOLATED: 'false' })
      expect(isStagingMediaHost(u.hostname)).toBe(false)
    } finally { for (const k of ['APP_ENV', 'PREVIEW_MEDIA_TARGET_ISOLATED', 'BUNNY_CDN_HOSTNAME']) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k] } }
  })
  it('the extension comes from the origin URL, jpeg folds to jpg, anything else is unsupported', () => {
    expect(extOfUrl('archive://r@c/ca-e01/x/INAX_VN_A%2BB.webp')).toBe('webp')
    expect(extOfUrl('archive://r@c/a.JPEG')).toBe('jpg')
    expect(extOfUrl('archive://r@c/a.gif')).toBeNull()
    expect(extOfUrl('archive://r@c/noext')).toBeNull()
  })
  it('checkObject judges the public object: ok, missing, wrong type, too large, hash mismatch, network error, redirect', async () => {
    const body = bytesOf('webp-bytes-1')
    const o = { key: objectKey(sha(body), 'webp'), ext: 'webp', sha256: sha(body), bytes: body.length }
    const serve = (over = {}) => cdn(new Map([[o.key, { body, type: 'image/webp', ...over }]]))
    expect(await checkObject(o, { fetchImpl: serve() })).toBe('ok')
    expect(await checkObject(o, { fetchImpl: cdn(new Map()) })).toBe('missing')
    expect(await checkObject(o, { fetchImpl: serve({ type: 'text/html' }) })).toBe('wrong_type')
    expect(await checkObject(o, { fetchImpl: serve({ type: 'image/webp; charset=binary' }) })).toBe('ok')
    expect(await checkObject({ ...o, bytes: body.length + 1 }, { fetchImpl: serve() })).toBe('hash_mismatch')
    expect(await checkObject({ ...o, sha256: SHA_A }, { fetchImpl: serve() })).toBe('hash_mismatch')
    expect(await checkObject(o, { fetchImpl: serve({ body: Buffer.alloc(MAX_OBJECT_BYTES + 1) }) })).toBe('too_large')
    expect(await checkObject(o, { fetchImpl: cdn(new Map(), { boom: true }) })).toBe('error')
    expect(await checkObject(o, { fetchImpl: cdn(new Map(), { redirect: true }) })).toBe('error')
    expect(await checkObject(o, { fetchImpl: async () => new Response('x', { status: 503 }) })).toBe('error')
  })
})

describe('locating an object: canonical key first, then the allowed prefix (pure)', () => {
  const body = bytesOf('webp-bytes-2')
  const o = { key: objectKey(sha(body), 'webp'), ext: 'webp', sha256: sha(body), bytes: body.length }
  const alt = `${ALT_KEY_PREFIXES[0]}${o.key}`
  const at = (key, buf = body, type = 'image/webp') => cdn(new Map([[key, { body: buf, type }]]))
  it('accepts the canonical key, then the allowed prefix where the Owner folder landed, and records where it was found', async () => {
    expect(ALT_KEY_PREFIXES).toEqual(['ca-media-upload-set-v2/']) // an exact allow-list, never an input
    expect(await locateObject(o, { fetchImpl: at(o.key) })).toEqual({ key: o.key, result: 'ok' })
    expect(await locateObject(o, { fetchImpl: at(alt) })).toEqual({ key: alt, result: 'ok' })
    expect(await locateObject(o, { fetchImpl: cdn(new Map([[o.key, { body, type: 'image/webp' }], [alt, { body, type: 'image/webp' }]])) })).toEqual({ key: o.key, result: 'ok' }) // the canonical key wins
  })
  it('reports a real mismatch rather than missing, and missing at the canonical key when nowhere', async () => {
    expect(await locateObject(o, { fetchImpl: cdn(new Map()) })).toEqual({ key: o.key, result: 'missing' })
    expect(await locateObject(o, { fetchImpl: at(alt, bytesOf('other bytes')) })).toEqual({ key: alt, result: 'hash_mismatch' })
    expect(await locateObject(o, { fetchImpl: at(alt, body, 'text/html') })).toEqual({ key: alt, result: 'wrong_type' })
  })
})

describe('upload set rules (pure)', () => {
  const row = (over, key = { brand: 'TOTO', market: 'VN', mfr_code: 'X1' }) => ({ key, payload: { source: 'manufacturer_site', rights: 'manufacturer_authorized', role: 'photo', status: 'selected', verified: true, kind: 'listing_derivative', hero_grade: 'B', aspect: '4:5', width: 960, height: 1200, bytes: 100, sha256: SHA_A,
    url: 'archive://repo@aa42b8e2502e35e11bd9792646f038e96c67f905/ca-e01/m2-01/listing-4x5/X1.webp', storage_ref: 'archive:repo@aa42b8e2502e35e11bd9792646f038e96c67f905:ca-e01/m2-01/listing-4x5/X1.webp', ...over } })
  const pkg = (rows) => ({ schema: 'dpg-ca-patches/1', patches: [{ kind: 'media_meta', label: 'p', rows }, { kind: 'content', label: 'c', rows: [{ key: {}, payload: {} }] }] })
  it('parses an archive reference exactly', () => {
    expect(parseArchiveRef('archive:dongphugia-governance-archive@aa42b8e2502e35e11bd9792646f038e96c67f905:ca-e01/a%2Bb.webp')).toEqual({ repo: 'dongphugia-governance-archive', commit: 'aa42b8e2502e35e11bd9792646f038e96c67f905', path: 'ca-e01/a%2Bb.webp' })
    expect(parseArchiveRef('https://x/y')).toBeNull()
    expect(parseArchiveRef('archive:r@short:path')).toBeNull()
  })
  it('selects only selected, verified, non-master files still referenced from the archive, one object per hash', () => {
    const rows = [
      row({}), row({}, { brand: 'TOTO', market: 'VN', mfr_code: 'X2' }), // same file for two options: one object, two rows
      row({ sha256: 'b'.repeat(64), kind: 'hero_master', url: 'archive://r@aa42b8e2502e35e11bd9792646f038e96c67f905/m.png', storage_ref: 'archive:r@aa42b8e2502e35e11bd9792646f038e96c67f905:m.png' }),
      row({ sha256: 'c'.repeat(64), status: 'candidate' }), row({ sha256: 'd'.repeat(64), verified: false }),
      row({ sha256: 'e'.repeat(64), storage_ref: 'bunny:dpg-media-staging:public/catalogue/v1/ee/x.webp' }), // already delivered
      row({ sha256: '9'.repeat(64), kind: 'detail', hero_grade: null, aspect: null, url: 'https://dpg-products.b-cdn.net/migrated/toto/x.jpg' }), // already a live https image: displayable, never copied
      row({ sha256: 'f'.repeat(64), kind: 'detail', hero_grade: null, aspect: null, url: 'archive://r@aa42b8e2502e35e11bd9792646f038e96c67f905/d.png', storage_ref: 'archive:r@aa42b8e2502e35e11bd9792646f038e96c67f905:d.png' }),
    ]
    const picked = selectDeliverables(pkg(rows))
    expect(picked).toHaveLength(2)
    expect(picked.find((o) => o.sha256 === SHA_A)).toMatchObject({ rows: 2, ext: 'webp', content_type: 'image/webp' })
    expect(picked.find((o) => o.sha256 === 'f'.repeat(64))).toMatchObject({ rows: 1, ext: 'png', kind: 'detail' })
  })
  it('judges a file: hash, size, format, geometry and the 4:5 WebP rule of a derivative', () => {
    const blob = bytesOf('x'.repeat(100)); const o = { sha256: sha(blob), bytes: 100, ext: 'webp', width: 960, height: 1200, kind: 'listing_derivative' }
    const px = { format: 'webp', width: 960, height: 1200 }
    expect(judgeFile(o, blob, px)).toBeNull()
    expect(judgeFile(o, null, px)).toBe('ARCHIVE_BLOB_MISSING')
    expect(judgeFile({ ...o, bytes: 99 }, blob, px)).toBe('BYTES_DIFFER')
    expect(judgeFile({ ...o, sha256: SHA_A }, blob, px)).toBe('SHA256_DIFFERS')
    expect(judgeFile(o, blob, { ...px, format: 'png' })).toBe('FORMAT_DIFFERS')
    expect(judgeFile(o, blob, { ...px, width: 900 })).toBe('GEOMETRY_DIFFERS')
    expect(judgeFile({ ...o, width: 1000, height: 1000 }, blob, { format: 'webp', width: 1000, height: 1000 })).toBe('DERIVATIVE_NOT_4X5_WEBP')
    expect(judgeFile({ ...o, bytes: MAX_OBJECT_BYTES + 1 }, Buffer.alloc(MAX_OBJECT_BYTES + 1), px)).toBe('SIZE_OUT_OF_BOUNDS')
  })
  it('refuses to build a set when one archive file is missing, and verifies the CDN without a credential', async () => {
    const r = await buildUploadSet({ clone: '/nonexistent-clone', pkg: pkg([row({})]), out: '/tmp/never-written-media-set' })
    expect(r).toMatchObject({ ok: false, problems: [{ reason: 'ARCHIVE_BLOB_MISSING' }] })
    const objs = selectDeliverables(pkg([row({})]))
    expect((await verifyCdn(objs, { fetchImpl: cdn(new Map()) })).counts).toEqual({ missing: 1 })
  })
})

// ---- the operation against a real PostgreSQL, real plan DDL, rows written by the real engine ----
const integrationUrl = process.env.CA_CANDIDATE_PG_URL || process.env.POSTGRES_SNAPSHOT_INTEGRATION_URL
const loopback = (() => { try { return ['localhost', '127.0.0.1', '::1'].includes(new URL(integrationUrl ?? '').hostname.replace(/^\[|\]$/g, '')) } catch { return false } })()
const shaN = (n) => String(n).repeat(64).slice(0, 64)
const page = (o) => ({ market: 'VN', parser: 'ca-official-parser/2', specs: [], features: [], finishes: [], images: [], description_chars: 0, ...o, canonical_url: o.url })
const OFFICIAL = [page({ brand: 'TOTO', source: 'vn.toto.com', url: 'https://vn.toto.com/ms885dw25/', page_sha256: shaN(1), page_title_code: 'MS885DW25', product_code: 'MS885DW25#XW', name: 'Bàn cầu 1 khối', list_price_vnd: 32233000, size: 'L722 x W386 x H546 (mm)', specs: [['Chất liệu', 'Sứ']] })]
const LEGACY = [{ id: 1, sku: 'MS885DW25#XW', b: 'toto', pr: 24175000, lp: 32233000, sp: 24175000 }]
const COMMERCIAL = LEGACY.map((l) => ({ id: l.id, src: 'hita', pu: '2026-07-02T00:00:00+00:00', iu: null, slug: `legacy-${l.id}` }))

describe.skipIf(!integrationUrl || !loopback)('m2-media-storage (PostgreSQL, real plan DDL, rows from the patch engine)', () => {
  const dbName = `ca_media_${process.pid}`
  let admin, c, lock
  const q = async (sql, p = []) => (await c.query(sql, p)).rows
  const key = { brand: 'TOTO', market: 'VN', mfr_code: 'MS885DW25#XW' }
  const REF = (name) => `archive:repo@aa42b8e2502e35e11bd9792646f038e96c67f905:ca-e01/${name}`
  const file = { master: bytesOf('master-png-bytes'), heroA: bytesOf('hero-webp-bytes-A'), photo: bytesOf('photo-jpg-bytes'), missing: bytesOf('never uploaded'), swapped: bytesOf('expected content'), candidate: bytesOf('candidate-webp'), alt: bytesOf('hero-webp-bytes-ALT') }
  const base = { source: 'manufacturer_site', rights: 'manufacturer_authorized', role: 'photo', status: 'selected', selection_reason: 'd06_native_grade_B', verified: true, has_alpha: true }
  const master = { ...base, kind: 'hero_master', hero_grade: 'B', url: 'archive://repo@aa42/m.png', storage_ref: REF('m.png'), sha256: sha(file.master), width: 1300, height: 1300, bytes: file.master.length }
  const hero = (name, buf, over = {}) => ({ ...base, kind: 'listing_derivative', hero_grade: 'B', aspect: '4:5', url: `archive://repo@aa42/${name}.webp`, storage_ref: REF(`${name}.webp`), sha256: sha(buf), width: 960, height: 1200, bytes: buf.length, derivative_of_url: master.url, ...over })
  const photo = { ...base, kind: 'detail', hero_grade: null, url: 'archive://repo@aa42/photo.jpg', storage_ref: REF('photo.jpg'), sha256: sha(file.photo), width: 1200, height: 1200, bytes: file.photo.length }
  const served = () => new Map([
    [objectKey(sha(file.heroA), 'webp'), { body: file.heroA, type: 'image/webp' }],
    [objectKey(sha(file.photo), 'jpg'), { body: file.photo, type: 'image/jpeg' }],
    [objectKey(sha(file.swapped), 'webp'), { body: bytesOf('someone replaced the file'), type: 'image/webp' }],
  ])
  const stage = async (label, rows) => applyPatch(c, (await stagePatch(c, { kind: 'media_meta', producer: 'claude', label, version: 'test/1', rows })).id)

  beforeAll(async () => {
    lock = await lockCluster(integrationUrl)
    admin = new pg.Client({ connectionString: integrationUrl }); await admin.connect()
    await admin.query(`create database ${dbName}`)
    const u = new URL(integrationUrl); u.pathname = `/${dbName}`
    c = new pg.Client({ connectionString: u.toString() }); await c.connect()
    await loadFoundationSchema(c)
    await runStages(c, buildBundle({ official: OFFICIAL, legacy: LEGACY, commercial: COMMERCIAL, specs: {}, images: [], capturedOn: '2026-12-02' }))
    await stage('m-master', [{ key, payload: master }])
    await stage('m-live', [{ key, payload: { ...photo, url: 'https://dpg-products.b-cdn.net/migrated/toto/live.jpg', sha256: shaN(7), storage_ref: REF('live.jpg') } }]) // an existing DPG image with a live url
    await stage('m-rows', [
      { key, payload: hero('heroA', file.heroA) }, { key, payload: photo },
      { key, payload: hero('missing', file.missing) }, { key, payload: hero('swapped', file.swapped) },
      { key, payload: hero('candidate', file.candidate, { status: 'candidate', hero_grade: null, selection_reason: 'grade_D_candidate' }) },
    ])
  }, 120000)
  afterAll(async () => {
    await c?.end()
    await admin?.query(`drop database if exists ${dbName} with (force)`)
    await admin?.end()
    await unlockCluster(lock)
  })

  const state = () => q(`select regexp_replace(m.url, '^archive://repo@aa42/', '') as url, left(m.storage_ref, 7) as ref_kind, m.storage_ref, m.status from dpg_catalog.media m order by m.url`)

  it('status counts where the selected bytes live before anything moves: archive only', async () => {
    const s = await m2Status(c)
    expect(s.media_delivery).toEqual([{ kind: 'detail', storage: 'archive', n: 1 }, { kind: 'detail', storage: 'live_cdn', n: 1 }, { kind: 'hero_master', storage: 'archive', n: 1 }, { kind: 'listing_derivative', storage: 'archive', n: 3 }])
  })

  it('moves only the rows whose object is verified on the CDN: a missing object and a swapped file stay on the archive; masters and candidates are never candidates', async () => {
    const steps = []
    const r = await m2MediaStorage(c, { fetchImpl: cdn(served()) }, (x) => steps.push(x.step))
    expect(r).toMatchObject({ candidate_rows: 4, distinct_objects: 4, checked: { ok: 2, missing: 1, hash_mismatch: 1 }, rows_moved: 2, zone: 'dpg-media-staging', cdn_host: 'dpg-media-staging.b-cdn.net' })
    expect(r.failures.map((f) => f.result).sort()).toEqual(['hash_mismatch', 'missing'])
    expect(r.patch).toMatchObject({ status: 'applied', updated: 2, inserted: 0 })
    expect(steps).toEqual(['media-storage-checked', 'media-storage-applied'])
    const rows = Object.fromEntries((await state()).map((x) => [x.url, x]))
    expect(rows['heroA.webp'].storage_ref).toBe(storageRefOf(objectKey(sha(file.heroA), 'webp'))) // the delivered key, the zone, nothing else changed
    expect(rows['photo.jpg'].storage_ref).toBe(storageRefOf(objectKey(sha(file.photo), 'jpg')))
    expect(rows['missing.webp'].ref_kind).toBe('archive')
    expect(rows['swapped.webp'].ref_kind).toBe('archive')
    expect(rows['candidate.webp'].ref_kind).toBe('archive') // not selected: never delivered
    expect(rows['m.png'].ref_kind).toBe('archive') // masters stay in the private archive
    expect(rows['https://dpg-products.b-cdn.net/migrated/toto/live.jpg'].ref_kind).toBe('archive') // a live https url is displayable as it is: never copied to the zone
    expect(rows['heroA.webp'].url).toBe('heroA.webp') // the origin identity is untouched
  })

  it('every other column of a moved row is unchanged, and the derivative still names its master', async () => {
    const r = (await q(`select m.hero_grade, m.kind, m.status, m.verified, m.aspect, m.width, m.height, m.bytes::int as bytes, m.has_alpha, m.source, m.rights, (select d.url from dpg_catalog.media d where d.id = m.derivative_of) as master_url from dpg_catalog.media m where m.url like '%heroA.webp'`))[0]
    expect(r).toEqual({ hero_grade: 'B', kind: 'listing_derivative', status: 'selected', verified: true, aspect: '4:5', width: 960, height: 1200, bytes: file.heroA.length, has_alpha: true, source: 'manufacturer_site', rights: 'manufacturer_authorized', master_url: master.url })
  })

  it('status now counts the delivered rows', async () => {
    const s = await m2Status(c)
    expect(s.media_delivery).toEqual([{ kind: 'detail', storage: 'cdn_zone', n: 1 }, { kind: 'detail', storage: 'live_cdn', n: 1 }, { kind: 'hero_master', storage: 'archive', n: 1 }, { kind: 'listing_derivative', storage: 'archive', n: 2 }, { kind: 'listing_derivative', storage: 'cdn_zone', n: 1 }])
  })

  it('a replay changes nothing; once the missing object is uploaded the next run moves exactly that row', async () => {
    const again = await m2MediaStorage(c, { fetchImpl: cdn(served()) })
    expect(again).toMatchObject({ candidate_rows: 2, checked: { missing: 1, hash_mismatch: 1 }, rows_moved: 0, patch: null })
    const objects = served(); objects.set(objectKey(sha(file.missing), 'webp'), { body: file.missing, type: 'image/webp' })
    const last = await m2MediaStorage(c, { fetchImpl: cdn(objects) })
    expect(last).toMatchObject({ candidate_rows: 2, checked: { ok: 1, hash_mismatch: 1 }, rows_moved: 1, patch: { status: 'applied', updated: 1 } })
    expect((await state()).find((x) => x.url === 'missing.webp').ref_kind).toBe('bunny:d')
  })

  it('the latest batch rolls back exactly from the before-image: the row returns to the archive reference', async () => {
    const before = (await state()).filter((x) => x.ref_kind === 'bunny:d').length
    const rb = await m2Rollback(c)
    expect(rb).toMatchObject({ state: 'rolled_back' })
    expect((await state()).filter((x) => x.ref_kind === 'bunny:d').length).toBe(before - 1)
    expect((await state()).find((x) => x.url === 'missing.webp').storage_ref).toBe(REF('missing.webp'))
  })

  it('an object that sits under the allowed prefix is accepted and the row records the key where it was found', async () => {
    await stage('m-alt', [{ key, payload: hero('alt', file.alt) }])
    const altKey = `${ALT_KEY_PREFIXES[0]}${objectKey(sha(file.alt), 'webp')}`
    const r = await m2MediaStorage(c, { fetchImpl: cdn(new Map([[altKey, { body: file.alt, type: 'image/webp' }]])) })
    expect(r).toMatchObject({ rows_moved: 1, at_alternate_prefix: 1, checked: { ok: 1 }, patch: { status: 'applied', updated: 1 } })
    expect((await state()).find((x) => x.url === 'alt.webp').storage_ref).toBe(storageRefOf(altKey))
    expect((await m2MediaStorage(c, { fetchImpl: cdn(new Map([[altKey, { body: file.alt, type: 'image/webp' }]])) })).rows_moved).toBe(0) // replay: nothing more to move
  })

  it('refuses a row it cannot name: nothing in the zone, no candidates, no patch', async () => {
    await c.query(`update dpg_catalog.media set storage_ref = 'bunny:dpg-media-staging:x' where status = 'selected'`)
    const r = await m2MediaStorage(c, { fetchImpl: cdn(new Map()) })
    expect(r).toMatchObject({ candidate_rows: 0, distinct_objects: 0, rows_moved: 0, patch: null })
  })

  it('storageRow carries every column and names a Card-level row by its product key', () => {
    const row = storageRow({ id: '1', sku_id: null, product_id: 5, url: 'archive://r@c/p.webp', source: 's', rights: 'r', role: 'photo', status: 'selected', selection_reason: null, kind: 'detail', hero_grade: null, sha256: SHA_A, width: 1, height: 1, bytes: '10', has_alpha: false, aspect: null, verified: true,
      storage_ref: 'archive:r@c:p.webp', derivative_of_url: null, sku_brand: null, sku_market: null, mfr_code: null, card_brand: 'INAX', card_market: 'VN', product_key: 'pk' }, objectKey(SHA_A, 'webp'))
    expect(row.key).toEqual({ brand: 'INAX', market: 'VN', product_key: 'pk' })
    expect(row.payload).toMatchObject({ url: 'archive://r@c/p.webp', bytes: 10, storage_ref: storageRefOf(objectKey(SHA_A, 'webp')) })
    expect(row.payload).not.toHaveProperty('derivative_of_url')
  })
})
