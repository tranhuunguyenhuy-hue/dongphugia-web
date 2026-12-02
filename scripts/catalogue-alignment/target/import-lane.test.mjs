// @vitest-environment node
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { linkLegacy } from '../../../supabase/functions/_shared/catalogue/import.mjs'
import { LEGACY } from '../../release/governance-policy.mjs'
import { assertTargetUrl, targetFor } from '../../release/plan-sql.mjs'
import { buildBundle } from './build-import-bundle.mjs'
import { lockCluster, unlockCluster } from './cluster-lock.mjs'
import { SEED_TABLES, WRITTEN_TABLES, assertBundleShape, assertLoopbackUrl, execute, laneGate, publishRows, runImport, runStages, tableChecksum, validateRequest } from './import-lane.mjs'
import { loadPlanSchema } from './load-schema.mjs'
import { ddlSlices } from './load-schema.mjs'

// The TEST import lane against a real PostgreSQL with the REAL plan DDL (both plans, role names renamed per run). Unit tests (request shape,
// lane gates, bundle shape) always run; the database part is skipped unless a loopback server is configured.
const REPO = 'tranhuunguyenhuy-hue/dongphugia-web'
const SHA_A = 'a'.repeat(40)
const policy = { mode: 'autonomous', backupGate: 'waived-d09', stepApproval: 'automated' }
const good = { repo: REPO, ref: 'refs/heads/main', actor: 'dongphugia-claude-agent[bot]', githubSha: SHA_A, mainHead: SHA_A, quality: { state: 'success' }, holders: [], uatIssue: undefined, policy }
const UPLOAD = '11111111-2222-4333-8444-555555555555'

describe('import lane: request shape and gates (pure)', () => {
  it('accepts the four operations and requires the upload id and the pinned bundle hash only where they matter', () => {
    expect(validateRequest({ operation: 'status' })).toBeNull()
    expect(validateRequest({ operation: 'rollback-latest' })).toBeNull()
    expect(validateRequest({ operation: 'discard', uploadId: UPLOAD })).toBeNull()
    expect(validateRequest({ operation: 'import', uploadId: UPLOAD, bundleSha256: 'a'.repeat(64) })).toBeNull()
    for (const op of ['m2-status', 'm2-normalize', 'm2-rollback']) expect(validateRequest({ operation: op })).toBeNull()
    expect(validateRequest({ operation: 'm2-apply-patch', patchId: '7' })).toBeNull()
    expect(validateRequest({ operation: 'm2-apply-patch' })).toBe('PATCH_ID_INVALID')
    expect(validateRequest({ operation: 'm2-apply-patch', patchId: '0' })).toBe('PATCH_ID_INVALID')
    expect(validateRequest({ operation: 'drop' })).toBe('OPERATION_INVALID')
    expect(validateRequest({ operation: 'import', bundleSha256: 'a'.repeat(64) })).toBe('UPLOAD_ID_INVALID')
    expect(validateRequest({ operation: 'import', uploadId: 'nope', bundleSha256: 'a'.repeat(64) })).toBe('UPLOAD_ID_INVALID')
    expect(validateRequest({ operation: 'import', uploadId: UPLOAD })).toBe('BUNDLE_SHA256_REQUIRED')
    expect(validateRequest({ operation: 'import', uploadId: UPLOAD, bundleSha256: 'ABC' })).toBe('BUNDLE_SHA256_REQUIRED')
    expect(validateRequest({ operation: 'status', uatIssue: '0' })).toBe('UAT_ISSUE_INVALID')
  })
  it('runs for the Owner and the agent Apps under the autonomous policy, and only for the Owner under the legacy policy', () => {
    expect(laneGate(good)).toBeNull()
    expect(laneGate({ ...good, actor: 'dongphugia-codex-agent[bot]' })).toBeNull()
    expect(laneGate({ ...good, actor: 'tranhuunguyenhuy-hue' })).toBeNull()
    expect(laneGate({ ...good, actor: 'dongphugia-claude-agent[bot]', policy: LEGACY })).toBe('ACTOR_NOT_ALLOWED')
    expect(laneGate({ ...good, actor: 'someone-else' })).toBe('ACTOR_NOT_ALLOWED')
  })
  it('refuses another repository, a branch, a superseded SHA, a missing or red quality run and an unknown lock state', () => {
    expect(laneGate({ ...good, repo: 'other/repo' })).toBe('REPOSITORY_NOT_ALLOWED')
    expect(laneGate({ ...good, ref: 'refs/heads/x' })).toBe('REF_NOT_MAIN')
    expect(laneGate({ ...good, mainHead: 'b'.repeat(40) })).toMatch(/^SUPERSEDED/)
    expect(laneGate({ ...good, quality: { state: 'missing' } })).toBe('QUALITY_NOT_PASSED state=missing')
    expect(laneGate({ ...good, quality: { state: 'failure' } })).toBe('QUALITY_NOT_PASSED state=failure')
    expect(laneGate({ ...good, holders: null })).toBe('LOCK_STATE_UNKNOWN')
  })
  it('the UAT lock must be free or held by the issue the run names', () => {
    expect(laneGate({ ...good, holders: [{ number: 618 }], uatIssue: '618' })).toBeNull()
    expect(laneGate({ ...good, holders: [{ number: 618 }], uatIssue: undefined })).toBe('STAGING_UAT_LOCKED issue=#618')
    expect(laneGate({ ...good, holders: [{ number: 700 }], uatIssue: '618' })).toBe('STAGING_UAT_LOCKED issue=#700')
    expect(laneGate({ ...good, holders: [{ number: 618 }, { number: 700 }], uatIssue: '618' })).toMatch(/^LOCK_AMBIGUOUS/)
  })
  it('the bundle shape mirrors the function schema: tag, date, arrays, caps', () => {
    const ok = { schema: 'ca-import/1', captured_on: '2026-12-02', official: [{}], legacy: [{ id: 1, sku: 'A', b: 'toto' }], commercial: [{ id: 1 }], specs: {}, images: [[1, 'u']] }
    expect(assertBundleShape(ok)).toBe(ok)
    expect(assertBundleShape({ ...ok, images: null })).toBeTruthy()
    for (const patch of [{ schema: 'ca-import/2' }, { captured_on: '2026-12' }, { official: [1] }, { legacy: [{ id: '1', sku: 'A', b: 'x' }] }, { commercial: [{}] }, { specs: [] }, { images: [['x']] }, { official: 'x' }]) {
      expect(() => assertBundleShape({ ...ok, ...patch }), JSON.stringify(patch)).toThrow('BUNDLE_INVALID')
    }
    expect(() => assertBundleShape(null)).toThrow('BUNDLE_INVALID')
  })
})

describe('import lane: workflow and target (static)', () => {
  const workflow = readFileSync('.github/workflows/m3-test-catalogue-import.yml', 'utf8')
  const script = readFileSync('scripts/catalogue-alignment/target/import-lane.mjs', 'utf8')
  it('runs only in the TEST environment with the TEST credential, from main, for the release actors, in the shared TEST writer group', () => {
    expect(workflow).toContain('environment: m3-test-functions')
    expect(workflow).toContain('DATABASE_URL: ${{ secrets.M3_TEST_SQL_DATABASE_URL }}')
    expect([...workflow.matchAll(/secrets\.([A-Z0-9_]+)/g)].map((m) => m[1])).toEqual(['M3_TEST_SQL_DATABASE_URL'])
    expect(workflow).toContain("github.ref == 'refs/heads/main'")
    expect(workflow).toContain('inputs.approved_source_sha == github.sha')
    expect(workflow).toContain('node scripts/release/governance-policy.mjs actor "$ACTOR"')
    expect(workflow).toContain('group: m2-fixed-staging')
    expect(workflow).not.toMatch(/bonxyxluzlxfkdetryoo|environment: (Production|production-sql-apply|runtime-backup)/)
  })
  it('the scratch database is a loopback service container with the image pinned like the quality workflow, never a hosted one', () => {
    const pinned = readFileSync('.github/workflows/quality.yml', 'utf8').match(/image: (postgres:17\.6-bookworm@sha256:[0-9a-f]{64})/)?.[1]
    expect(pinned).toBeTruthy()
    expect(workflow).toContain(`image: ${pinned}`)
    expect(workflow).toContain('SCRATCH_DATABASE_URL: postgresql://postgres@127.0.0.1:55432/postgres')
    expect(workflow).toContain('- 55432:5432')
  })
  it('never interpolates an input into a shell command: inputs reach the script only through env', () => {
    const runBlocks = workflow.split('\n').filter((l) => /^\s+run:/.test(l) || /^\s{10,}[^#\s].*\$\{\{ *inputs\./.test(l))
    expect(runBlocks.filter((l) => /inputs\./.test(l))).toEqual([])
    for (const name of ['OPERATION', 'UPLOAD_ID', 'BUNDLE_SHA256', 'UAT_ISSUE']) expect(workflow).toMatch(new RegExp(`${name}: \\$\\{\\{ inputs\\.`))
  })
  it('the target is fixed to TEST in the script (never an input) and a Production URL is refused before any connection', () => {
    expect(script).toContain("targetFor('test')")
    expect(script).not.toMatch(/RELEASE_ENV|process\.env\.(TARGET|PROJECT_REF)/)
    const target = targetFor('test')
    expect(() => assertTargetUrl('postgresql://postgres.bonxyxluzlxfkdetryoo:x@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres', target)).toThrow()
    expect(() => assertTargetUrl('postgresql://postgres@127.0.0.1:5432/postgres', target)).toThrow()
    expect(() => assertTargetUrl(`postgresql://postgres.${target.ref}:x@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres`, target)).not.toThrow()
  })
})

const integrationUrl = process.env.CA_CANDIDATE_PG_URL || process.env.POSTGRES_SNAPSHOT_INTEGRATION_URL
const loopback = (() => { try { return ['localhost', '127.0.0.1', '::1'].includes(new URL(integrationUrl ?? '').hostname.replace(/^\[|\]$/g, '')) } catch { return false } })()

const sha = (n) => String(n).repeat(64).slice(0, 64)
const page = (o) => ({ market: 'VN', parser: 'ca-official-parser/2', specs: [], features: [], finishes: [], images: [], description_chars: 0, ...o, canonical_url: o.url })
const OFFICIAL = [
  page({ brand: 'TOTO', source: 'vn.toto.com', url: 'https://vn.toto.com/ms885dw25/', page_sha256: sha(1), page_title_code: 'MS885DW25', product_code: 'MS885DW25#XW', name: 'Bàn cầu 1 khối kèm nắp rửa điện tử WASHLET', list_price_vnd: 32233000, specs: [['Tâm xả', '305 (mm)'], ['Kích thước', 'L701 x W387 x H645 (mm)']], images: ['https://vn.toto.com/a.png'] }),
  page({ brand: 'TOTO', source: 'vn.toto.com', url: 'https://vn.toto.com/tlg01309bb-6365/', page_sha256: sha(3), page_title_code: 'TLG01309BB', product_code: 'TLG01309BB#PARENT', name: 'Vòi chậu gật gù nóng lạnh', list_price_vnd: 10231000,
    finishes: [{ code: 'TLG01309BB#PARENT', label: 'Trắng bóng', list_price_vnd: 10231000 }, { code: 'TLG01309BB#MBL', label: 'Đen mờ', list_price_vnd: 15590000, image: 'https://vn.toto.com/b.jpg' }] }),
  page({ brand: 'INAX', source: 'www.inax.com.vn', url: 'https://www.inax.com.vn/vi/products/toilet/bon-cau-1-khoi-ac-969vn/', site_section: 'toilet', page_sha256: sha(8), product_code: 'AC-969VN', name: 'Bồn cầu 1 khối AC-969VN', type_label: 'Bàn cầu 1 khối', list_price_vnd: 6680000, specs: [['Tâm xả', '305 (mm)']], images: ['https://www.inax.com.vn/AC-969VN.png'] }),
  page({ brand: 'INAX', source: 'www.inax.com.vn', url: 'https://www.inax.com.vn/vi/products/basin/syn-al-2094v/', site_section: 'basin', page_sha256: sha('a'), product_code: 'AL-2094V(EC/FC)', name: 'Chậu rửa đặt bàn AL-2094V', type_label: 'Chậu rửa đặt bàn', size: '500 x 400 mm', list_price_vnd: 1 }),
]
const LEGACY_ROWS = [{ id: 1, sku: 'MS885DW25#XW', b: 'toto', pr: 24175000, lp: 32233000, sp: 24175000 }, { id: 3, sku: 'TLG01309BB#MBL', b: 'toto', pr: 15590000 }, { id: 5, sku: 'AC-969VN/BW1', b: 'inax', pr: 5210000 }]
const COMMERCIAL = LEGACY_ROWS.map((l) => ({ id: l.id, src: 'hita', pu: '2026-07-02T00:00:00+00:00', iu: null, slug: `legacy-${l.id}` }))
const IMAGES = [[1, '~p/ms885dw25-avt.jpg', 'main', 0, ''], [1, '~p/ms885dw25-htt-1.jpg', 'gallery', 1, ''], [5, '~p/ac-969vn-avt.jpg', 'main', 0, '']]
const bundleObject = () => buildBundle({ official: OFFICIAL, legacy: LEGACY_ROWS, commercial: COMMERCIAL, specs: {}, images: IMAGES, capturedOn: '2026-12-02' })
const gzBuffer = (obj) => gzipSync(Buffer.from(JSON.stringify(obj)))
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex')
const STAGE_NAMES = ['official-toto', 'official-inax', 'legacy-merge', 'dpg-images', 'media-selection']

describe.skipIf(!integrationUrl || !loopback)('import lane: stages in place (PostgreSQL, SET-only elevation, real plan DDL)', () => {
  const tag = `${process.pid}`
  const dbName = `ca_l_${tag}`, rw = `ca_l_rw_${tag}`, ro = `ca_l_ro_${tag}`, sess = `ca_l_sess_${tag}`
  let admin, owner, lane, lock
  const q = async (sql, p = []) => (await owner.query(sql, p)).rows
  const stage = async (id, buf, size = 400) => {
    const b64 = buf.toString('base64'), total = Math.ceil(b64.length / size)
    await q('delete from dpg_catalog.import_stage where upload_id = $1', [id])
    for (let i = 0; i < total; i++) await q('insert into dpg_catalog.import_stage(upload_id, seq, total, payload) values ($1,$2,$3,$4)', [id, i, total, b64.slice(i * size, (i + 1) * size)])
    return total
  }
  const code = async (p) => { try { await p; return 'OK' } catch (e) { return e.message } }
  const run = (request, log) => (request.operation === 'import' ? runImport(lane, { uploadId: request.uploadId, bundleSha256: request.bundleSha256, log }) : execute(lane, request, log))

  beforeAll(async () => {
    lock = await lockCluster(integrationUrl)
    admin = new pg.Client({ connectionString: integrationUrl }); await admin.connect()
    for (const r of [rw, ro, sess]) await admin.query(`drop role if exists ${r}`).catch(() => undefined)
    await admin.query(`create database ${dbName}`)
    const url = new URL(integrationUrl); url.pathname = `/${dbName}`
    owner = new pg.Client({ connectionString: url.toString() }); await owner.connect()
    await owner.query(`create role ${sess} login nosuperuser`)
    const rename = (sql) => sql.replaceAll('dpg_catalog_rw', rw).replaceAll('dpg_catalog_ro', ro).replaceAll('to postgres with', `to ${sess} with`)
    for (const slice of [...ddlSlices(), ...ddlSlices('test-ca-m1-admin', ['001-create-stage.sql', '002-grant-admin-set.sql'])]) await owner.query(rename(slice))
    const laneUrl = new URL(url); laneUrl.username = sess
    lane = new pg.Client({ connectionString: laneUrl.toString() }); await lane.connect()
  }, 120000)
  afterAll(async () => {
    await lane?.end()
    await owner?.end()
    await admin?.query(`drop database if exists ${dbName} with (force)`)
    for (const r of [rw, ro, sess]) await admin?.query(`drop role if exists ${r}`).catch(() => undefined)
    await admin?.end()
    await unlockCluster(lock)
  })

  it('the lane login has no standing access: only SET ROLE to the catalogue role (SET-only membership) reads or writes', async () => {
    expect(await code(lane.query('select count(*) from dpg_catalog.sku'))).toMatch(/permission denied/)
    expect(await code(lane.query('select count(*) from dpg_catalog.import_stage'))).toMatch(/permission denied/)
    await lane.query(`set role ${rw}`)
    expect(await code(run({ operation: 'status' }))).toBe('OK')
  })

  it('refuses an unknown upload, an incomplete upload, a bundle that is not a bundle and a hash that is not the pinned one, writing nothing', async () => {
    const buf = gzBuffer(bundleObject())
    expect(await code(run({ operation: 'import', uploadId: UPLOAD, bundleSha256: sha256(buf) }))).toBe('UPLOAD_NOT_FOUND')
    await q('insert into dpg_catalog.import_stage(upload_id, seq, total, payload) values ($1, 0, 3, $2)', [UPLOAD, 'AAAA'])
    expect(await code(run({ operation: 'import', uploadId: UPLOAD, bundleSha256: sha256(buf) }))).toBe('UPLOAD_INCOMPLETE')
    const junk = gzBuffer({ hello: 'world' })
    await stage(UPLOAD, junk)
    expect(await code(run({ operation: 'import', uploadId: UPLOAD, bundleSha256: sha256(junk) }))).toBe('BUNDLE_INVALID')
    await stage(UPLOAD, buf)
    expect(await code(run({ operation: 'import', uploadId: UPLOAD, bundleSha256: sha('0') }))).toBe('BUNDLE_SHA256_MISMATCH')
    expect(await q('select (select count(*)::int from dpg_catalog.import_batch) b, (select count(*)::int from dpg_catalog.product) p')).toEqual([{ b: 0, p: 0 }])
  })

  it('imports every stage in the Admin page order through the shared importer, stamps captured_on, one applied batch per changing stage', async () => {
    const buf = gzBuffer(bundleObject())
    await stage(UPLOAD, buf)
    const seen = []
    const out = await run({ operation: 'import', uploadId: UPLOAD, bundleSha256: sha256(buf) }, (r) => seen.push(r.stage))
    expect(seen).toEqual(STAGE_NAMES)
    expect(out.stages.map((s) => s.stage)).toEqual(STAGE_NAMES)
    expect(out.bundle_sha256).toBe(sha256(buf))
    expect(out.stages.every((s) => s.wall_ms >= 0 && s.cpu_ms >= 0)).toBe(true)
    expect(out.stages.filter((s) => s.batch_id).length).toBeGreaterThanOrEqual(4)
    expect(await q('select (select count(*)::int from dpg_catalog.product) as cards, (select count(*)::int from dpg_catalog.sku) as skus, (select count(*)::int from dpg_catalog.code) as codes, (select count(*)::int from dpg_catalog.legacy_link) as legacy_links')).toEqual([{ cards: 4, skus: 4, codes: 6, legacy_links: 3 }]) // the AL-2094V(EC/FC) page is an identity exception, not a sku
    expect((await q(`select count(*)::int n from dpg_catalog.import_batch where state <> 'applied'`))[0].n).toBe(0)
    expect(await q(`select count(*)::int n from dpg_catalog.source_document where captured_on is distinct from '2026-12-02'::date`)).toEqual([{ n: 0 }])
    expect((await q('select count(*)::int n from dpg_catalog.source_document'))[0].n).toBeGreaterThan(0)
  })

  it('a re-run is idempotent: no new batch, no change', async () => {
    const before = await q('select count(*)::int n from dpg_catalog.import_batch')
    const buf = gzBuffer(bundleObject())
    const out = await run({ operation: 'import', uploadId: UPLOAD, bundleSha256: sha256(buf) })
    expect(out.stages.every((s) => s.batch_id === null && s.changes === 0)).toBe(true)
    expect(await q('select count(*)::int n from dpg_catalog.import_batch')).toEqual(before)
  })

  it('a shared-banner exclusion made by the images stage survives a re-run of the legacy merge (the two stages no longer flip the same rows)', async () => {
    const banner = '~p/shared-banner.jpg'
    const commercial = COMMERCIAL.map((r) => (r.id === 1 ? { ...r, iu: banner } : r))
    const merge = () => linkLegacy(lane, { legacy: LEGACY_ROWS, commercial, specs: {}, label: 'legacy merge with a commercial image' })
    expect((await merge()).batchId).not.toBeNull() // first assertion: the commercial image becomes a candidate
    const row = () => q(`select role, status, selection_reason from dpg_catalog.media where url = $1`, [banner])
    expect(await row()).toEqual([{ role: 'photo', status: 'candidate', selection_reason: null }])
    await q(`update dpg_catalog.media set role = 'description', status = 'excluded', selection_reason = 'shared_banner' where url = $1`, [banner]) // what the images stage decides with the usage count
    expect((await merge()).batchId).toBeNull() // a plain candidate assertion changes nothing
    expect(await row()).toEqual([{ role: 'description', status: 'excluded', selection_reason: 'shared_banner' }])
  })

  it('rolls back only the latest applied batch, last in first out', async () => {
    const applied = (await q(`select id from dpg_catalog.import_batch where state = 'applied' order by id desc`)).map((r) => String(r.id))
    const first = await run({ operation: 'rollback-latest' })
    expect(first).toMatchObject({ batch_id: applied[0], state: 'rolled_back' })
    const second = await run({ operation: 'rollback-latest' })
    expect(second).toMatchObject({ batch_id: applied[1], state: 'rolled_back' })
    expect(await q(`select count(*)::int n from dpg_catalog.import_batch where state = 'applied'`)).toEqual([{ n: applied.length - 2 }])
  })

  it('discard removes only the staged chunks of that upload; a later import of it is refused', async () => {
    const chunks = (await q('select count(*)::int n from dpg_catalog.import_stage where upload_id = $1', [UPLOAD]))[0].n
    expect(chunks).toBeGreaterThan(0)
    expect(await run({ operation: 'discard', uploadId: UPLOAD })).toMatchObject({ deleted: chunks })
    expect(await q('select count(*)::int n from dpg_catalog.import_stage')).toEqual([{ n: 0 }])
    expect(await code(run({ operation: 'import', uploadId: UPLOAD, bundleSha256: sha('0') }))).toBe('UPLOAD_NOT_FOUND')
  })
})

describe.skipIf(!integrationUrl || !loopback)('import lane: scratch build and bulk publish (PostgreSQL, real plan DDL)', () => {
  const tag = `${process.pid}`
  const dbT = `ca_p_t_${tag}`, dbS = `ca_p_s_${tag}`, dbO = `ca_p_o_${tag}`, rw = `ca_p_rw_${tag}`, ro = `ca_p_ro_${tag}`, sess = `ca_p_sess_${tag}`
  let admin, target, lane, scratch, oracle, lock
  const q = async (sql, p = []) => (await target.query(sql, p)).rows
  const code = async (p) => { try { await p; return 'OK' } catch (e) { return e.message } }
  const urlFor = (db, user) => { const u = new URL(integrationUrl); u.pathname = `/${db}`; if (user) u.username = user; return u.toString() }
  const buf = gzBuffer(bundleObject())
  const request = { operation: 'import', uploadId: UPLOAD, bundleSha256: sha256(buf) }
  const stageUpload = async (b = buf, size = 400) => {
    const b64 = b.toString('base64'), total = Math.ceil(b64.length / size)
    await q('delete from dpg_catalog.import_stage where upload_id = $1', [UPLOAD])
    for (let i = 0; i < total; i++) await q('insert into dpg_catalog.import_stage(upload_id, seq, total, payload) values ($1,$2,$3,$4)', [UPLOAD, i, total, b64.slice(i * size, (i + 1) * size)])
  }
  const resetTarget = () => q(`truncate ${WRITTEN_TABLES.map((t) => `dpg_catalog.${t}`).join(', ')} restart identity cascade`)
  const volatile = async (c) => (await c.query(`select column_name as col from information_schema.columns where table_schema = 'dpg_catalog' and data_type like 'timestamp%'`)).rows.map((r) => r.col)

  beforeAll(async () => {
    lock = await lockCluster(integrationUrl)
    admin = new pg.Client({ connectionString: integrationUrl }); await admin.connect()
    for (const r of [rw, ro, sess]) await admin.query(`drop role if exists ${r}`).catch(() => undefined)
    for (const d of [dbT, dbS, dbO]) await admin.query(`create database ${d}`)
    target = new pg.Client({ connectionString: urlFor(dbT) }); await target.connect()
    await target.query(`create role ${sess} login nosuperuser`)
    const rename = (sql) => sql.replaceAll('dpg_catalog_rw', rw).replaceAll('dpg_catalog_ro', ro).replaceAll('to postgres with', `to ${sess} with`)
    for (const slice of [...ddlSlices(), ...ddlSlices('test-ca-m1-admin', ['001-create-stage.sql', '002-grant-admin-set.sql'])]) await target.query(rename(slice))
    lane = new pg.Client({ connectionString: urlFor(dbT, sess) }); await lane.connect()
    await lane.query(`set role ${rw}`)
    scratch = new pg.Client({ connectionString: urlFor(dbS) }); await scratch.connect()
    oracle = new pg.Client({ connectionString: urlFor(dbO) }); await oracle.connect()
    await loadPlanSchema(oracle)
    await runStages(oracle, bundleObject()) // the reference: the same stages run in place on a database of its own
  }, 120000)
  afterAll(async () => {
    for (const c of [lane, scratch, oracle, target]) await c?.end()
    for (const d of [dbT, dbS, dbO]) await admin?.query(`drop database if exists ${d} with (force)`)
    for (const r of [rw, ro, sess]) await admin?.query(`drop role if exists ${r}`).catch(() => undefined)
    await admin?.end()
    await unlockCluster(lock)
  })

  it('the scratch server must be loopback', () => {
    expect(() => assertLoopbackUrl('postgresql://postgres@127.0.0.1:55432/postgres')).not.toThrow()
    expect(() => assertLoopbackUrl('postgresql://postgres@localhost/postgres')).not.toThrow()
    expect(() => assertLoopbackUrl('postgresql://postgres.uybumsnyqpwcidjxmfsv:x@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres')).toThrow('SCRATCH_MUST_BE_LOOPBACK')
    expect(() => assertLoopbackUrl('not a url')).toThrow('SCRATCH_DATABASE_URL_INVALID')
  })

  it('refuses without a scratch database, on a hash that is not the pinned one and on an unknown upload, writing nothing', async () => {
    await stageUpload()
    expect(await code(execute(lane, request, () => {}))).toBe('SCRATCH_DATABASE_REQUIRED')
    expect(await code(execute(lane, { ...request, bundleSha256: sha('0') }, () => {}, { scratch }))).toBe('BUNDLE_SHA256_MISMATCH')
    expect(await code(execute(lane, { ...request, uploadId: '99999999-2222-4333-8444-555555555555' }, () => {}, { scratch }))).toBe('UPLOAD_NOT_FOUND')
    expect(await q('select (select count(*)::int from dpg_catalog.import_batch) b, (select count(*)::int from dpg_catalog.product) p')).toEqual([{ b: 0, p: 0 }])
  })

  it('publishes the scratch build to the empty catalogue in one transaction: every table equals an in-place import, ids and sequences continue', async () => {
    const seen = []
    const out = await execute(lane, request, (r) => seen.push(r.stage ?? `publish:${r.publish}`), { scratch })
    expect(out.stages.map((s) => s.stage)).toEqual(STAGE_NAMES)
    expect(out.after.totals).toMatchObject({ cards: 4, skus: 4, codes: 6, legacy_links: 3 })
    expect(seen.filter((x) => x.startsWith('publish:')).map((x) => x.slice(8))).toEqual([...WRITTEN_TABLES])
    const skip = await volatile(oracle)
    for (const t of [...WRITTEN_TABLES, ...SEED_TABLES]) {
      const [a, b] = [await tableChecksum(target, t, skip), await tableChecksum(oracle, t, skip)]
      expect({ t, ...a }, t).toEqual({ t, ...b })
      if (WRITTEN_TABLES.includes(t)) expect(out.published[t], t).toBe(a.n)
    }
    expect(out.after.batches.every((b) => b.state === 'applied')).toBe(true)
    const maxBatch = (await q('select max(id)::int m from dpg_catalog.import_batch'))[0].m
    const next = await lane.query(`insert into dpg_catalog.import_batch(label, input_sha256) values ('sequence probe', 'x') returning id::int as id`)
    expect(next.rows[0].id).toBe(maxBatch + 1)
    await lane.query(`delete from dpg_catalog.import_batch where label = 'sequence probe'`)
  })

  it('a second publish is refused because the catalogue is not empty, and nothing changes', async () => {
    const before = await tableChecksum(target, 'media')
    expect(await code(execute(lane, request, () => {}, { scratch }))).toBe('TEST_CATALOGUE_NOT_EMPTY:import_batch')
    expect(await tableChecksum(target, 'media')).toEqual(before)
  })

  it('rollback keeps working on the published change log: the latest applied batch first', async () => {
    const latest = String((await q(`select max(id)::int m from dpg_catalog.import_batch where state = 'applied'`))[0].m)
    expect(await execute(lane, { operation: 'rollback-latest' })).toMatchObject({ batch_id: latest, state: 'rolled_back' })
    expect((await q(`select state from dpg_catalog.import_batch where id = $1`, [latest]))[0].state).toBe('rolled_back')
    expect((await q(`select count(*)::int n from dpg_catalog.media where status = 'selected'`))[0].n).toBe(0) // the media selection batch was the latest
  })

  it('fails closed and writes nothing when the copy does not match (checksum), when a seed row differs or when the columns drifted', async () => {
    await resetTarget(); await stageUpload()
    // 1. a trigger that alters what is stored: the per-table checksum catches it and the whole transaction rolls back
    await q(`create function dpg_catalog.ca_mangle() returns trigger language plpgsql as $$ begin new.url := new.url || 'x'; return new; end $$`)
    await q('create trigger ca_mangle before insert on dpg_catalog.media for each row execute function dpg_catalog.ca_mangle()')
    expect(await code(execute(lane, request, () => {}, { scratch }))).toBe('PUBLISH_CHECKSUM_MISMATCH:media')
    expect(await q('select (select count(*)::int from dpg_catalog.import_batch) b, (select count(*)::int from dpg_catalog.product) p, (select count(*)::int from dpg_catalog.media) m')).toEqual([{ b: 0, p: 0, m: 0 }])
    await q('drop trigger ca_mangle on dpg_catalog.media'); await q('drop function dpg_catalog.ca_mangle()')
    // 2. a column the scratch build does not have
    await q('alter table dpg_catalog.price add column ca_drift int')
    expect(await code(execute(lane, request, () => {}, { scratch }))).toBe('SCHEMA_DRIFT:price')
    await q('alter table dpg_catalog.price drop column ca_drift')
    // 3. a seed row that differs
    const seeded = (await q('select count(*)::int n from dpg_catalog.brand'))[0].n
    await q('delete from dpg_catalog.brand where ctid = (select ctid from dpg_catalog.brand limit 1)')
    expect(await code(execute(lane, request, () => {}, { scratch }))).toBe('SEED_MISMATCH:brand')
    expect((await q('select count(*)::int n from dpg_catalog.brand'))[0].n).toBe(seeded - 1)
    expect(await q('select (select count(*)::int from dpg_catalog.import_batch) b, (select count(*)::int from dpg_catalog.product) p')).toEqual([{ b: 0, p: 0 }])
  })
})
