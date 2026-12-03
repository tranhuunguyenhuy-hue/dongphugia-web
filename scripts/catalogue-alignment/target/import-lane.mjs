#!/usr/bin/env node
// Project CA (#618) M1: the heavy catalogue batches (import stages, rollback) on the TEST project, run in the existing TEST lane
// (environment m3-test-functions, credential M3_TEST_SQL_DATABASE_URL) instead of the Edge Function. Measured on TEST 2026-12-02:
// the function stops the first official stage with `CPU Time exceeded` (HTTP 546, platform limit 2 s of CPU per request), while the same
// stage needs about a second of CPU locally before the hosted driver cost; rollback is thousands of statements too.
// The data path is unchanged: the private bundle is uploaded through the authenticated Admin page into dpg_catalog.import_stage; this
// lane reads exactly those chunks, pins their sha256, and runs the SAME shared importer (supabase/functions/_shared/catalogue/import.mjs).
// Round trips, not CPU, then decide the run time: the importer issues tens of thousands of sequential statements (about three per
// row), and a CI runner is ~175 ms away from the TEST database (measured: 8.6 minutes inside the first stage, hours for the full run).
// So `import` runs the importer on a loopback scratch PostgreSQL in the runner (local run: about 40 s), then publishes the resulting
// rows to TEST in ONE transaction with bulk statements, keeping ids, import_batch and change_log (rollback keeps working), and verifies
// a checksum per table before committing. It refuses unless the TEST catalogue is still empty and its seed rows equal the scratch seeds.
//   env: DATABASE_URL (TEST only) · SCRATCH_DATABASE_URL (loopback only, import) · OPERATION (status|import|rollback-latest|discard|m2-status|m2-normalize|m2-apply-patch|m2-commercial|m2-legacy-values|m2-stage-upload|m2-rollback)
//        UPLOAD_ID · BUNDLE_SHA256 · PATCH_ID · PAYLOAD_GZ_B64 · PAYLOAD_SHA256 · UAT_ISSUE
//        GITHUB_ACTIONS gates: repository, main, release actor policy, exact main HEAD, green `quality`, UAT lock (free or the named issue)
// FAIL CLOSED: Production never (target ref + contract), no standing role (SET ROLE dpg_catalog_rw, SET-only membership), never prints data.
import pg from 'pg'
import { importDpgImages, importOfficial, linkLegacy, rollbackBatch, selectMedia } from '../../../supabase/functions/_shared/catalogue/import.mjs'
import { BUNDLE_SCHEMA } from './build-import-bundle.mjs'
import { loadPlanSchema } from './load-schema.mjs'
import { assertContract, assertTargetUrl, targetFor } from '../../release/plan-sql.mjs'
import { isAllowedReleaseActor, loadPolicy } from '../../release/governance-policy.mjs'
import { DEFAULT_REPOSITORY, SHA, appendSummary, currentMainHead, github, isMain, qualityState } from '../../release/lib.mjs'
import { readHolders } from '../../release/staging-lock.mjs'
import { m2Ingest, m2ItemRead } from './m2-ingest.mjs'
import { M2_OPERATIONS, m2ApplyPatch, m2ApplyStaged, m2Normalize, m2Rollback, m2Status } from './m2-ops.mjs'
import { m2Commercial } from './m2-commercial.mjs'
import { m2LegacyValues } from './m2-legacy.mjs'
import { inflateJson, readStagedGzip } from './staged-upload.mjs'
import { m2StageUpload, m2StageUploads } from './m2-upload.mjs'
import { m2MediaStorage } from './m2-media-storage.mjs'

export const OPERATIONS = Object.freeze(['status', 'import', 'rollback-latest', 'discard', ...M2_OPERATIONS])
export const CATALOGUE_ROLE = 'dpg_catalog_rw'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const LOCK = "hashtext('m6-production-sql-apply')" // the lock every TEST/Production SQL writer takes: never two writers on one database
const fail = (code, detail = '') => { throw new Error(detail ? `${code}:${detail}` : code) }

/** Pure: shape of the request. Returns an error code or null. */
export function validateRequest({ operation, uploadId, bundleSha256, uatIssue, patchId, payloadGzB64, payloadSha256 } = {}) {
  if (!OPERATIONS.includes(operation)) return 'OPERATION_INVALID'
  if (operation === 'm2-apply-patch' && !/^[1-9][0-9]{0,9}$/.test(String(patchId ?? ''))) return 'PATCH_ID_INVALID'
  if (operation === 'm2-apply-staged' && patchId && !/^[1-9][0-9]{0,9}$/.test(String(patchId))) return 'PATCH_ID_INVALID'
  if ((operation === 'm2-commercial' || operation === 'm2-legacy-values' || operation === 'm2-stage-uploads' || operation === 'm2-ingest-check' || operation === 'm2-ingest' || operation === 'm2-item-read') && (!/^[A-Za-z0-9+/]+={0,2}$/.test(payloadGzB64 ?? '') || !/^[0-9a-f]{64}$/.test(payloadSha256 ?? ''))) return 'PAYLOAD_REQUIRED'
  if ((operation === 'import' || operation === 'discard' || operation === 'm2-stage-upload') && !UUID.test(uploadId ?? '')) return 'UPLOAD_ID_INVALID'
  if ((operation === 'import' || operation === 'm2-stage-upload') && !/^[0-9a-f]{64}$/.test(bundleSha256 ?? '')) return 'BUNDLE_SHA256_REQUIRED'
  if (uatIssue && !/^[1-9][0-9]{0,6}$/.test(String(uatIssue))) return 'UAT_ISSUE_INVALID'
  return null
}

/**
 * Pure: the workflow-level gates. A TEST data write is not a Staging deploy, so the UAT lock only has to be free or held by the issue
 * the run names (same rule of one holder: another issue's lock refuses).
 */
export function laneGate({ repo, ref, actor, githubSha, mainHead, quality, holders, uatIssue, policy }) {
  if (repo !== DEFAULT_REPOSITORY) return 'REPOSITORY_NOT_ALLOWED'
  if (ref !== 'refs/heads/main') return 'REF_NOT_MAIN'
  if (!isAllowedReleaseActor(actor, policy)) return 'ACTOR_NOT_ALLOWED'
  if (!SHA.test(githubSha ?? '')) return 'GITHUB_SHA_INVALID'
  if (mainHead !== githubSha) return `SUPERSEDED main=${mainHead ?? 'UNKNOWN'}`
  if (quality?.state !== 'success') return `QUALITY_NOT_PASSED state=${quality?.state ?? 'UNKNOWN'}`
  if (!Array.isArray(holders)) return 'LOCK_STATE_UNKNOWN'
  if (holders.length > 1) return `LOCK_AMBIGUOUS holders=${holders.map((h) => `#${h.number}`).join(',')}`
  if (holders.length === 1 && Number(uatIssue) !== holders[0].number) return `STAGING_UAT_LOCKED issue=#${holders[0].number}`
  return null
}

const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
/** Pure: structural check of the decoded bundle (the Edge Function's zod schema, caps included). Throws BUNDLE_INVALID. */
export function assertBundleShape(b) {
  const bad = () => fail('BUNDLE_INVALID')
  if (!isPlain(b) || b.schema !== BUNDLE_SCHEMA || !/^\d{4}-\d\d-\d\d$/.test(b.captured_on ?? '')) bad()
  if (!Array.isArray(b.official) || b.official.length > 5000 || !b.official.every(isPlain)) bad()
  if (!Array.isArray(b.legacy) || b.legacy.length > 30000 || !b.legacy.every((r) => isPlain(r) && Number.isInteger(r.id) && typeof r.sku === 'string' && typeof r.b === 'string')) bad()
  if (!Array.isArray(b.commercial) || b.commercial.length > 30000 || !b.commercial.every((r) => isPlain(r) && Number.isInteger(r.id))) bad()
  if (!isPlain(b.specs)) bad()
  if (b.images !== null && (!Array.isArray(b.images) || b.images.length > 200000 || !b.images.every((r) => Array.isArray(r) && Number.isInteger(r[0]) && typeof r[1] === 'string'))) bad()
  return b
}

/** Reads and decodes the chunks the Admin page staged. Returns the gzip sha256 and the validated bundle. */
export async function readStagedBundle(client, uploadId) {
  const { gz, sha256 } = await readStagedGzip(client, uploadId)
  return { sha256, bundle: assertBundleShape(inflateJson(gz, 'BUNDLE_INVALID')) }
}

async function counts(client) {
  const one = async (sql) => (await client.query(sql)).rows
  const [totals, prices, media, readiness, eligibility, exceptions, batches] = await Promise.all([
    one(`select (select count(*)::int from dpg_catalog.product) as cards, (select count(*)::int from dpg_catalog.sku) as skus, (select count(*)::int from dpg_catalog.code) as codes,
      (select count(*)::int from dpg_catalog.legacy_link) as legacy_links, (select count(*)::int from dpg_catalog.import_stage) as staged_chunks`),
    one('select status, count(*)::int as n from dpg_catalog.price group by 1 order by 1'),
    one(`select coalesce(selection_reason, '(none)') as reason, status, count(*)::int as n from dpg_catalog.media where status <> 'candidate' or selection_reason is not null group by 1, 2 order by 1, 2`),
    one(`select brand, count(*)::int as skus, count(*) filter (where data_ready)::int as ready_skus, count(distinct product_id)::int as cards, count(distinct product_id) filter (where data_ready)::int as ready_cards
      from dpg_catalog.sku_readiness where kind <> 'kitchen_out_of_scope' group by 1 order by 1`),
    one(`select count(*) filter (where can_list)::int as can_list, count(*) filter (where can_buy)::int as can_buy, count(*) filter (where can_quote)::int as can_quote,
      count(*) filter (where can_index)::int as can_index, count(*) filter (where via_exception)::int as via_exception, count(*) filter (where identity_blocked)::int as identity_blocked from dpg_catalog.sku_eligibility`),
    one('select kind, state, count(*)::int as n from dpg_catalog.exception group by 1, 2 order by 1, 2'),
    one(`select b.id::text as id, b.label, b.state, (select count(*)::int from dpg_catalog.change_log l where l.batch_id = b.id) as changes from dpg_catalog.import_batch b order by b.id`),
  ])
  return { totals: totals[0], prices, media, readiness, eligibility: eligibility[0], exceptions, batches }
}

const cpuMs = (u) => Math.round((u.user + u.system) / 1000)

/** Runs every stage in the order of the Admin page (one batch each, idempotent) on `client`. `log` receives one record per stage. */
export async function runStages(client, bundle, log = () => {}) {
  const captured = bundle.captured_on
  const official = async (brand) => {
    const out = await importOfficial(client, { brand, records: bundle.official, label: `official ${brand} ${captured}` })
    if (out.batchId) {
      await client.query('begin')
      try {
        await client.query(`update dpg_catalog.source_document set captured_on = $1::date where id in (select (row_pk ->> 'id')::bigint from dpg_catalog.change_log where batch_id = $2 and table_name = 'source_document' and op = 'insert')`, [captured, out.batchId])
        await client.query('commit')
      } catch (error) { await client.query('rollback'); throw error }
    }
    return out
  }
  const stages = [
    ['official-toto', () => official('TOTO')],
    ['official-inax', () => official('INAX')],
    ['legacy-merge', () => linkLegacy(client, { legacy: bundle.legacy, commercial: bundle.commercial, specs: Object.fromEntries(Object.entries(bundle.specs).map(([k, v]) => [Number(k), v])), label: `legacy merge ${captured}` })],
    ...(bundle.images ? [['dpg-images', () => importDpgImages(client, { images: bundle.images, slice: [0, 1], label: 'dpg images' })]] : []),
    ['media-selection', () => selectMedia(client, { label: 'media selection' })],
  ]
  const results = []
  for (const [stage, run] of stages) {
    const c0 = process.cpuUsage(), t0 = Date.now()
    const out = await run()
    const record = { stage, batch_id: out.batchId ?? null, changes: out.changes, wall_ms: Date.now() - t0, cpu_ms: cpuMs(process.cpuUsage(c0)) }
    results.push(record); log(record)
  }
  return results
}

/** Reads the staged upload from `client`, pins its hash, and runs every stage ON THAT SAME DATABASE (local or small data only). */
export async function runImport(client, { uploadId, bundleSha256, log = () => {} }) {
  const { sha256, bundle } = await readStagedBundle(client, uploadId)
  if (sha256 !== bundleSha256) fail('BUNDLE_SHA256_MISMATCH')
  return { bundle_sha256: sha256, captured_on: bundle.captured_on, stages: await runStages(client, bundle, log) }
}

// ---------------------------------------------------------------- scratch build and bulk publish
// Tables the importer writes, in foreign-key insert order (import_batch first, change_log last); `brand` is a plan seed and must be equal.
export const WRITTEN_TABLES = Object.freeze(['import_batch', 'source_document', 'product', 'sku', 'code', 'code_conflict', 'exception', 'media', 'legacy_link', 'price', 'change_log'])
export const SEED_TABLES = Object.freeze(['brand'])
const SEQUENCE_TABLES = Object.freeze(['import_batch', 'source_document', 'product', 'sku', 'code', 'exception', 'media', 'change_log'])
const CHUNK_ROWS = 3000
const IDENT = /^[a-z][a-z0-9_]*$/
const ident = (name) => { if (!IDENT.test(name)) fail('IDENTIFIER_INVALID', name); return name }
const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '::1', '[::1]']

/** The scratch database is dropped and rebuilt on every import, so it must be a loopback server (the runner's own service container). */
export function assertLoopbackUrl(databaseUrl) {
  let url; try { url = new URL(databaseUrl) } catch { fail('SCRATCH_DATABASE_URL_INVALID') }
  if (!LOOPBACK_HOSTS.includes(url.hostname)) fail('SCRATCH_MUST_BE_LOOPBACK')
}

async function primaryKey(client, table) {
  const rows = (await client.query(`select a.attname as col from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
    where i.indrelid = $1::regclass and i.indisprimary order by array_position(i.indkey::int2[], a.attnum)`, [`dpg_catalog.${ident(table)}`])).rows
  if (!rows.length) fail('PRIMARY_KEY_MISSING', table)
  return rows.map((r) => ident(r.col))
}
async function columnsOf(client, table) {
  const rows = (await client.query(`select column_name as col from information_schema.columns where table_schema = 'dpg_catalog' and table_name = $1 and is_generated = 'NEVER' and is_identity = 'NO' order by ordinal_position`, [ident(table)])).rows
  return rows.map((r) => ident(r.col))
}
/** Row count and an order-independent-of-storage checksum of the whole table (`exclude` drops volatile keys, tests only). */
export async function tableChecksum(client, table, exclude = []) {
  const pk = (await primaryKey(client, table)).map((c) => `t.${c}`).join(', ')
  const r = (await client.query(`select count(*)::int as n, coalesce(md5(string_agg((to_jsonb(t) - $1::text[])::text, '|' order by ${pk})), '') as md5 from dpg_catalog.${ident(table)} t`, [exclude])).rows[0]
  return { n: r.n, md5: r.md5 }
}

/**
 * Copies the importer's rows from `src` (scratch) to `dst` (TEST) in ONE transaction. Fails closed, writing nothing, unless: every written
 * table on `dst` is empty, the seed rows and the column lists are equal, and after the copy every table has the same count and checksum.
 */
export async function publishRows(src, dst, { log = () => {}, chunk = CHUNK_ROWS } = {}) {
  await dst.query('begin')
  try {
    await dst.query("select pg_advisory_xact_lock(hashtext('dpg_catalog.import'))") // one import at a time, same lock as the importer
    for (const t of WRITTEN_TABLES) {
      const n = (await dst.query(`select count(*)::int as n from dpg_catalog.${ident(t)}`)).rows[0].n
      if (n !== 0) fail('TEST_CATALOGUE_NOT_EMPTY', t)
    }
    const columns = {}
    for (const t of [...WRITTEN_TABLES, ...SEED_TABLES]) {
      columns[t] = await columnsOf(src, t)
      if (JSON.stringify(columns[t]) !== JSON.stringify(await columnsOf(dst, t))) fail('SCHEMA_DRIFT', t)
    }
    for (const t of SEED_TABLES) {
      const [a, b] = [await tableChecksum(src, t), await tableChecksum(dst, t)]
      if (a.n !== b.n || a.md5 !== b.md5) fail('SEED_MISMATCH', t)
    }
    const copied = {}
    for (const t of WRITTEN_TABLES) {
      const pkCols = await primaryKey(src, t)
      const outer = pkCols.map((c) => `t.${c}`).join(', '), inner = pkCols.join(', ')
      const cols = columns[t].join(', ')
      let total = 0
      for (let offset = 0; ; offset += chunk) {
        const rows = (await src.query(`select coalesce(jsonb_agg(to_jsonb(t) order by ${outer}), '[]'::jsonb)::text as rows from (select * from dpg_catalog.${t} order by ${inner} offset $1 limit $2) t`, [offset, chunk])).rows[0].rows
        const count = JSON.parse(rows).length
        if (count === 0) break
        await dst.query(`insert into dpg_catalog.${t} (${cols}) select ${cols} from jsonb_populate_recordset(null::dpg_catalog.${t}, $1::jsonb)`, [rows])
        total += count
        if (count < chunk) break
      }
      copied[t] = total
    }
    for (const t of SEQUENCE_TABLES) {
      await dst.query(`select setval(pg_get_serial_sequence('dpg_catalog.${t}', 'id'), coalesce(max(id), 1), max(id) is not null) from dpg_catalog.${t}`)
    }
    for (const t of WRITTEN_TABLES) {
      const [a, b] = [await tableChecksum(src, t), await tableChecksum(dst, t)]
      if (a.n !== b.n || a.md5 !== b.md5 || a.n !== copied[t]) fail('PUBLISH_CHECKSUM_MISMATCH', t)
      log({ table: t, rows: a.n })
    }
    await dst.query('commit')
    return copied
  } catch (error) {
    await dst.query('rollback').catch(() => {})
    throw error
  }
}

/** Build on the scratch database, then publish to the target. The target is only read (staged upload, preconditions) until publish. */
export async function importViaScratch(target, scratch, { uploadId, bundleSha256, log = () => {} }) {
  const { sha256, bundle } = await readStagedBundle(target, uploadId)
  if (sha256 !== bundleSha256) fail('BUNDLE_SHA256_MISMATCH')
  await loadPlanSchema(scratch) // drops and rebuilds dpg_catalog on the loopback scratch database only
  const stages = await runStages(scratch, bundle, log)
  const t0 = Date.now()
  const published = await publishRows(scratch, target, { log: (r) => log({ publish: r.table, rows: r.rows }) })
  return { bundle_sha256: sha256, captured_on: bundle.captured_on, stages, published, publish_ms: Date.now() - t0 }
}

export async function rollbackLatestBatch(client) {
  const id = (await client.query(`select max(id)::text as id from dpg_catalog.import_batch where state = 'applied'`)).rows[0].id
  if (!id) fail('NO_APPLIED_BATCH')
  await rollbackBatch(client, id)
  return { batch_id: id, state: 'rolled_back' }
}

export async function discardUpload(client, uploadId) {
  return { deleted: (await client.query('delete from dpg_catalog.import_stage where upload_id = $1', [uploadId])).rowCount }
}

/** Runs one operation on an open connection (role already elevated). Pure of environment: tests call it directly. */
export async function execute(client, request, log = () => {}, { scratch } = {}) {
  const bad = validateRequest(request)
  if (bad) fail(bad)
  if (request.operation === 'import') {
    if (!scratch) fail('SCRATCH_DATABASE_REQUIRED')
    return { operation: 'import', ...(await importViaScratch(client, scratch, { uploadId: request.uploadId, bundleSha256: request.bundleSha256, log })), after: await counts(client) }
  }
  if (request.operation === 'm2-status') return { operation: 'm2-status', ...(await m2Status(client)) }
  if (request.operation === 'm2-normalize') return { operation: 'm2-normalize', ...(await m2Normalize(client, log)) }
  if (request.operation === 'm2-apply-patch') return { operation: 'm2-apply-patch', ...(await m2ApplyPatch(client, Number(request.patchId))) }
  if (request.operation === 'm2-commercial') return { operation: 'm2-commercial', ...(await m2Commercial(client, { payloadGzB64: request.payloadGzB64, payloadSha256: request.payloadSha256 }, log)) }
  if (request.operation === 'm2-legacy-values') return { operation: 'm2-legacy-values', ...(await m2LegacyValues(client, { payloadGzB64: request.payloadGzB64, payloadSha256: request.payloadSha256 }, log)) }
  if (request.operation === 'm2-stage-upload') return { operation: 'm2-stage-upload', ...(await m2StageUpload(client, { uploadId: request.uploadId, bundleSha256: request.bundleSha256 }, log)) }
  if (request.operation === 'm2-stage-uploads') return { operation: 'm2-stage-uploads', ...(await m2StageUploads(client, { payloadGzB64: request.payloadGzB64, payloadSha256: request.payloadSha256 }, log)) }
  if (request.operation === 'm2-apply-staged') return { operation: 'm2-apply-staged', ...(await m2ApplyStaged(client, { upTo: request.patchId ? Number(request.patchId) : null }, log)) }
  if (request.operation === 'm2-media-storage') return { operation: 'm2-media-storage', ...(await m2MediaStorage(client, {}, log)) }
  if (request.operation === 'm2-ingest-check') return { operation: 'm2-ingest-check', ...(await m2Ingest(client, { payloadGzB64: request.payloadGzB64, payloadSha256: request.payloadSha256 }, log, { dryRun: true })) }
  if (request.operation === 'm2-ingest') return { operation: 'm2-ingest', ...(await m2Ingest(client, { payloadGzB64: request.payloadGzB64, payloadSha256: request.payloadSha256 }, log)) }
  if (request.operation === 'm2-item-read') return { operation: 'm2-item-read', ...(await m2ItemRead(client, { payloadGzB64: request.payloadGzB64, payloadSha256: request.payloadSha256 })) }
  if (request.operation === 'm2-rollback') return { operation: 'm2-rollback', ...(await m2Rollback(client)) }
  if (request.operation === 'rollback-latest') return { operation: 'rollback-latest', ...(await rollbackLatestBatch(client)), after: await counts(client) }
  if (request.operation === 'discard') return { operation: 'discard', ...(await discardUpload(client, request.uploadId)), after: await counts(client) }
  return { operation: 'status', after: await counts(client) }
}

async function main() {
  const env = process.env
  const request = { operation: env.OPERATION, uploadId: env.UPLOAD_ID || undefined, bundleSha256: env.BUNDLE_SHA256 || undefined, uatIssue: env.UAT_ISSUE || undefined, patchId: env.PATCH_ID || undefined, payloadGzB64: env.PAYLOAD_GZ_B64 || undefined, payloadSha256: env.PAYLOAD_SHA256 || undefined }
  const bad = validateRequest(request)
  if (bad) fail(bad)
  if (!env.DATABASE_URL) fail('TEST_SQL_CREDENTIAL_MISSING')
  const target = targetFor('test') // the environment is fixed here, never an input: Production cannot be selected
  assertTargetUrl(env.DATABASE_URL, target)
  if (env.GITHUB_ACTIONS === 'true') {
    const api = github()
    const mainHead = await currentMainHead(api, env.GITHUB_REPOSITORY).catch(() => 'UNKNOWN')
    const quality = await qualityState(api, env.GITHUB_SHA, env.GITHUB_REPOSITORY).catch(() => ({ state: 'unknown' }))
    const holders = await readHolders(api, env.GITHUB_REPOSITORY).catch(() => null)
    const refused = laneGate({ repo: env.GITHUB_REPOSITORY, ref: env.GITHUB_REF, actor: env.GITHUB_ACTOR, githubSha: env.GITHUB_SHA, mainHead, quality, holders, uatIssue: request.uatIssue, policy: loadPolicy() })
    if (refused) fail('LANE_GATE', refused)
  }
  let scratch
  if (request.operation === 'import') {
    if (!env.SCRATCH_DATABASE_URL) fail('SCRATCH_DATABASE_URL_REQUIRED')
    assertLoopbackUrl(env.SCRATCH_DATABASE_URL)
    scratch = new pg.Client({ connectionString: env.SCRATCH_DATABASE_URL, application_name: 'dpg-ca-import-scratch' })
    await scratch.connect()
  }
  const client = new pg.Client({ connectionString: env.DATABASE_URL, application_name: 'dpg-ca-import', statement_timeout: 120000 })
  await client.connect()
  let locked = false
  const lines = []
  try {
    locked = (await client.query(`select pg_try_advisory_lock(${LOCK}) as ok`)).rows[0].ok
    if (!locked) fail('ANOTHER_TEST_WRITER_IN_PROGRESS')
    assertContract((await client.query('select project_name, region, environment, production_data_allowed, production_writes_allowed from dpg_control.target_contract limit 1').catch(() => ({ rows: [] }))).rows[0], target)
    await client.query(`set role ${CATALOGUE_ROLE}`) // SET-only membership: fails closed when the credential cannot elevate
    const result = await execute(client, request, (r) => {
      if (r.stage) console.log(`CA_IMPORT stage=${r.stage} batch=${r.batch_id ?? '-'} changes=${r.changes} wall_ms=${r.wall_ms} cpu_ms=${r.cpu_ms}`)
      else if (r.step) console.log(`CA_IMPORT m2 step=${r.step} status=${r.status} batch=${r.batch_id ?? '-'} inserted=${r.inserted ?? 0} updated=${r.updated ?? 0}${r.noop ? ' noop' : ''}`)
      else console.log(`CA_IMPORT publish table=${r.publish} rows=${r.rows}`)
      lines.push(r)
    }, { scratch })
    const refused = request.operation.startsWith('m2-ingest') && result.status === 'rejected' // a refused package must not look like a success to an agent that only reads the conclusion
    console.log(`CA_IMPORT status=${refused ? 'REJECTED' : 'PASS'} operation=${request.operation}`)
    console.log(JSON.stringify(result))
    appendSummary(`### TEST catalogue ${request.operation}\n\n\`\`\`json\n${JSON.stringify(result, null, 2)}\n\`\`\`\n`)
    if (refused) process.exitCode = 1
  } finally {
    await client.query('reset role').catch(() => {})
    if (locked) await client.query(`select pg_advisory_unlock(${LOCK})`).catch(() => {})
    await client.end().catch(() => {})
    await scratch?.end().catch(() => {})
  }
}

if (isMain(import.meta.url)) main().catch((error) => { console.log(`CA_IMPORT status=FAIL reason=${String(error.message).replace(/[A-Za-z0-9_-]{30,}/g, '[redacted]').slice(0, 120)}`); process.exit(1) })
