#!/usr/bin/env node
// Generates release/plans/prod-ca-catalogue (the Production Catalogue release plan) and release/prod-ca/manifest.json from
//   - the read-only TEST introspection (release/prod-ca/evidence/test-catalog-introspection.json) and its pinned fingerprint,
//   - the exported data chunks (snapshot-sql.mjs exportSql results), and the pinned TEST sequences.
// Deterministic: same inputs => byte-identical plan. Usage: node scripts/release/prod-ca/build-plan.mjs --chunks <dir-of-saved-export-results> [--check]
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, existsSync } from 'node:fs'
import path from 'node:path'
import { collectChunks } from './import-exports.mjs'
import { SHIP_TABLES } from './snapshot-sql.mjs'
import { PLAN_ID, PRODUCTION_PUBLIC_LOGIN, canonicalJson, md5, sha256, q } from './lib.mjs'
import { rolesAndSchemaSql, tablesSql, postLoadSql, viewsAndFunctionsSql, runtimeGrantSql, runtimeRevokeSql } from './schema.mjs'
import { forwardSql as ceilingForward, rollbackSql as ceilingRollback, stateExpr as ceilingState, OLD_CEILING, NEW_CEILING, OLD_SOURCE_MD5, PRODUCTION_OLD_MD5 } from './ceiling.mjs'
import { execFileSync } from 'node:child_process'
import { classifyLane, changedPaths } from '../risk-lane.mjs'

const ROOT = process.cwd()
const EV = path.join(ROOT, 'release/prod-ca/evidence')
const PLAN_DIR = path.join(ROOT, 'release/plans', PLAN_ID)
const S = 'dpg_catalog'
const STEP_BYTES_CAP = 4_000_000 // row text per data step (the executor reads the whole file; 900 s statement timeout is the plan limit)
const MIN_HEADROOM = 8 * 1024 * 1024 // scripts/m6/allowlist.json min_headroom_bytes (re-checked by the executor before every write)

const arg = (n) => { const i = process.argv.indexOf(n); return i < 0 ? null : process.argv[i + 1] }
const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'))

const doc = readJson(path.join(EV, 'test-catalog-introspection.json'))[0].doc
const fingerprint = readJson(path.join(EV, 'test-fingerprint.json')).components
const sequences = readJson(path.join(EV, 'sequences.json')).last_value
const capacity = existsSync(path.join(EV, 'capacity.json')) ? readJson(path.join(EV, 'capacity.json')) : {}
const tableDigests = existsSync(path.join(EV, 'table-digests.json')) ? readJson(path.join(EV, 'table-digests.json')) : null
const fpSql = readFileSync(path.join(ROOT, 'release/prod-ca/sql/fingerprint.sql'), 'utf8').replace(/^--.*\n/gm, '').trim()

const lines = (...a) => a.join('\n') + '\n'
const files = new Map() // name -> text
const steps = []
const put = (name, text) => { if (files.has(name)) throw new Error(`DUP_FILE:${name}`); files.set(name, text) }
let seq = 0

// ---------- environment polymorphism. TEST (environment preview_synthetic) already holds this Catalogue under its own role names, so every
// SQL step is a verified no-op there ("adopt"): the TEST lane records the step as applied only if TEST really is in the shipped state.
// Production/ci run the real step. One plan, one digest, both chains.
const ENV = `(select environment from dpg_control.target_contract limit 1)`
const TEST_ENV = `${ENV} = 'preview_synthetic'`
const dollarTag = (s, base) => { let tag = base; let i = 0; while (s.includes(`$${tag}$`)) tag = `${base}${(i += 1)}`; return tag }
const wrap = (sql) => { const tag = dollarTag(sql, 'b'); return `DO $tm$ BEGIN\n  IF ${TEST_ENV} THEN RETURN; END IF;\n  EXECUTE $${tag}$${sql}$${tag}$;\nEND $tm$;\n` }
const check = (prodExpr, testExpr) => `select case when ${TEST_ENV} then (${testExpr}) else (${prodExpr}) end as ok\n`

function addSqlStep({ id, deps = [], sql, pre, post, testPre, testPost, rollback, privileged = false, destructive = false, timeout = 120, note }) {
  seq += 1
  const base = `${String(seq).padStart(3, '0')}-${id}`
  put(`${base}.sql`, wrap(sql)); put(`${base}.pre.sql`, check(pre, testPre)); put(`${base}.post.sql`, check(post, testPost ?? testPre))
  put(`${base}.rollback.sql`, wrap(rollback))
  const step = { id, type: 'sql', depends_on: deps, sql: `${base}.sql`, precheck: `${base}.pre.sql`, postcheck: `${base}.post.sql`, rollback: { kind: 'sql', sql: `${base}.rollback.sql` } }
  if (privileged) step.privileged = true
  if (destructive) step.destructive = true
  if (timeout !== 60) step.statement_timeout_s = timeout
  if (note) step.note = note
  steps.push(step)
  return id
}

// ---------- shared check fragments (boolean expressions; each check file is ONE read-only query returning `ok`)
const headroom = (bytes) => `(select pg_database_size(current_database()) + ${bytes} + ${MIN_HEADROOM} <= t.hard_database_ceiling_bytes from dpg_control.target_contract t limit 1)`
const tzOk = `current_setting('TimeZone') = 'UTC'`
const fpExpr = (components) => {
  const vals = components.map((c) => `('${c}', '${fingerprint[c].md5}', ${fingerprint[c].items})`).join(', ')
  return `with fp as (${fpSql.replace(/;\s*$/, '')})\n  select (select count(*) from fp join (values ${vals}) v(component, digest, items) on v.component = fp.component and v.digest = fp.digest and v.items = fp.item_count) = ${components.length}`
}
const and = (...a) => a.filter(Boolean).join('\n  and ')

// ---------- data
const chunkDir = arg('--chunks')
const byTable = collectChunks(chunkDir)
const expectedRows = {}
for (const t of SHIP_TABLES) expectedRows[t.name] = (byTable.get(t.name) ?? []).reduce((a, c) => a + c.n, 0)
const rangePred = (t, first, last) => {
  const cols = `(${t.pk.map((c) => `"${c}"`).join(', ')})`
  const lit = (v) => (typeof v === 'number' ? String(v) : `'${String(v).replaceAll("'", "''")}'`)
  return `${cols} >= (${first.map(lit).join(', ')}) and ${cols} <= (${last.map(lit).join(', ')})`
}
const orderBy = (t) => t.pk.map((c) => `x."${c}"${['code', 'key', 'type48', 'attribute_key', 'brand', 'market', 'code_key', 'path'].includes(c) ? ' collate "C"' : ''}`).join(', ')
const unitCount = (u) => `(select count(*) from ${S}."${u.tbl}" x where ${u.pred})`
const unitMd5 = (u) => `(select md5(coalesce(string_agg(to_jsonb(x)::text, E'\\n' order by ${orderBy(u.t)}), '')) from ${S}."${u.tbl}" x where ${u.pred})`

const units = []
for (const t of SHIP_TABLES) {
  const chunks = byTable.get(t.name) ?? []
  const whole = chunks.length === 1 && ['brand', 'import_batch', 'attribute_def', 'attribute_applicability', 'code_conflict', 'exception', 'voucher', 'price', 'product', 'source_document', 'code', 'relation', 'legacy_link', 'legacy_url_inventory'].includes(t.name)
  for (const c of chunks) {
    const pred = whole ? 'true' : rangePred(t, c.first, c.last)
    units.push({ t, tbl: t.name, n: c.n, md5: c.md5, first: c.first, last: c.last, rows: c.rows, pred, bytes: c.rows.reduce((a, r) => a + r.length + 1, 0) })
  }
}
const dataSteps = []
for (const u of units) {
  const cur = dataSteps.at(-1)
  if (cur && cur.bytes + u.bytes <= STEP_BYTES_CAP) { cur.units.push(u); cur.bytes += u.bytes } else dataSteps.push({ units: [u], bytes: u.bytes })
}
const growthBytes = (sd) => Math.ceil(capacity.step_growth_bytes?.[sd.id] ?? sd.bytes * 1.3)
const totalGrowth = () => dataSteps.reduce((a, sd) => a + growthBytes(sd), 0) + (capacity.post_load_growth_bytes ?? 22 * 1024 * 1024)
dataSteps.forEach((sd, i) => { sd.id = `data-${String(i + 1).padStart(2, '0')}` })

// ---------- steps
const PRE_BASE = `(select count(*) = 1 from dpg_control.target_contract) and ${tzOk}`
const TEST_RUNTIME_ROLE = 'dpg_catalog_runtime_test'
const TEST_LOGIN = 'dpg_public_m3_test'
const GROWTH = '__TOTAL_GROWTH__'

// 1. function: admin-api at the candidate SHA. The cumulative release scope from the live Production SHA includes catalogue Admin routes; they answer
//    503 CATALOGUE_NOT_READY unless the Admin catalogue grants exist (plan test-ca-m1-admin is NOT part of Production), so deploying them is inert.
steps.push({ id: 'function', type: 'function', depends_on: [], function: 'admin-api', rollback: { kind: 'function-redeploy-previous' } })
// 2. worker: the Production combined Worker at the candidate SHA. No binding/flag change; the public surface stays the previous Public until a
//    separate reviewed flag/binding change. It precedes every SQL step because the ceiling step is destructive (DROP CONSTRAINT).
steps.push({ id: 'worker', type: 'worker', depends_on: ['function'], rollback: { kind: 'worker-rollback' } })

addSqlStep({
  id: 'ceiling-400mib', deps: ['worker'], privileged: true, destructive: true, timeout: 60,
  sql: ceilingForward(),
  pre: and(`(select count(*) = 1 from dpg_control.target_contract)`, tzOk, ceilingState('old'), `pg_database_size(current_database()) < ${OLD_CEILING}`),
  post: ceilingState('new'),
  testPre: `(select count(*) = 1 from dpg_control.target_contract where hard_database_ceiling_bytes = ${OLD_CEILING})`,
  rollback: ceilingRollback(),
  note: 'Owner decision A: internal ceiling 350 -> 400 MiB (free plan, no cost). Row + CHECK + 3 guard functions + alert view; TEST keeps its own 350 MiB contract (no-op there)',
})
addSqlStep({
  id: 'roles-schema', deps: ['ceiling-400mib'], privileged: true, timeout: 60,
  sql: rolesAndSchemaSql(doc),
  pre: and(PRE_BASE, `not exists (select 1 from pg_namespace where nspname = '${S}')`,
    `not exists (select 1 from pg_roles where rolname in ('dpg_catalog_ro', 'dpg_catalog_rw', 'dpg_catalog_runtime'))`,
    `exists (select 1 from pg_roles where rolname = '${PRODUCTION_PUBLIC_LOGIN}' and rolcanlogin and not rolsuper and not rolcreaterole and not rolbypassrls and not rolinherit)`,
    `(select rolcreaterole or rolsuper from pg_roles where rolname = current_user)`,
    `not exists (select 1 from pg_default_acl d where d.defaclnamespace = 0 and d.defaclrole = (select oid from pg_roles where rolname = current_user))`,
    headroom(GROWTH)),
  post: and(`exists (select 1 from pg_namespace where nspname = '${S}')`,
    `(select count(*) = 3 from pg_roles where rolname in ('dpg_catalog_ro', 'dpg_catalog_rw', 'dpg_catalog_runtime') and not rolcanlogin and not rolsuper and not rolcreaterole and not rolcreatedb and not rolbypassrls and not rolreplication and not rolinherit)`,
    `pg_has_role('dpg_catalog_runtime', 'dpg_catalog_ro', 'SET') and not pg_has_role('dpg_catalog_runtime', 'dpg_catalog_ro', 'USAGE')`,
    `not exists (select 1 from pg_auth_members m join pg_roles g on g.oid = m.roleid where g.rolname in ('dpg_catalog_ro', 'dpg_catalog_rw') and m.member = (select oid from pg_roles where rolname = '${PRODUCTION_PUBLIC_LOGIN}'))`),
  testPre: and(`exists (select 1 from pg_namespace where nspname = '${S}')`, `(select count(*) = 3 from pg_roles where rolname in ('dpg_catalog_ro', 'dpg_catalog_rw', '${TEST_RUNTIME_ROLE}'))`),
  rollback: lines(`DROP SCHEMA IF EXISTS ${S} CASCADE;`, 'DROP ROLE IF EXISTS dpg_catalog_runtime;', 'DROP ROLE IF EXISTS dpg_catalog_ro;', 'DROP ROLE IF EXISTS dpg_catalog_rw;'),
  note: 'additive: creates the dpg_catalog schema and three NOLOGIN roles; touches no existing object',
})
addSqlStep({
  id: 'tables', deps: ['roles-schema'], privileged: true, timeout: 120,
  sql: tablesSql(doc),
  pre: and(PRE_BASE, `exists (select 1 from pg_namespace where nspname = '${S}')`, `not exists (select 1 from pg_class c where c.relnamespace = '${S}'::regnamespace)`),
  post: and(`(${fpExpr(['columns', 'policies', 'sequences', 'tables'])})`, `(select count(*) from pg_class c where c.relnamespace = '${S}'::regnamespace and c.relkind = 'r') = ${doc.tables.length}`),
  testPre: and(`(${fpExpr(['columns', 'policies', 'sequences', 'tables'])})`, `(select count(*) from pg_class c where c.relnamespace = '${S}'::regnamespace and c.relkind = 'r') = ${doc.tables.length}`),
  rollback: lines(...doc.tables.map((t) => `DROP TABLE IF EXISTS ${S}.${q(t.name)} CASCADE;`), ...doc.sequences.map((s) => `DROP SEQUENCE IF EXISTS ${S}.${q(s.name)};`)),
})

let prev = 'tables'
for (const sd of dataSteps) {
  const ins = sd.units.map((u) => {
    const body = `[${u.rows.join(',')}]`
    const tag = dollarTag(body, 'pc')
    return `INSERT INTO ${S}.${q(u.tbl)} SELECT * FROM jsonb_populate_recordset(NULL::${S}.${q(u.tbl)}, $${tag}$${body}$${tag}$::jsonb);`
  })
  const head = lines(`-- ${sd.id}: ${sd.units.map((u) => `${u.tbl} ${u.n} rows${u.pred === 'true' ? '' : ` [${u.first.join(',')}..${u.last.join(',')}]`}`).join('; ')}`,
    '-- Rows are the pinned TEST snapshot (top-level NULL keys omitted); insert-only, one transaction.')
  const empty = sd.units.map((u) => `${unitCount(u)} = 0`)
  const full = sd.units.map((u) => and(`${unitCount(u)} = ${u.n}`, `${unitMd5(u)} = '${u.md5}'`))
  addSqlStep({
    id: sd.id, deps: [prev], timeout: 600,
    sql: head + ins.join('\n') + '\n',
    pre: and(PRE_BASE, headroom(growthBytes(sd)), `exists (select 1 from pg_class where oid = '${S}.${sd.units[0].tbl}'::regclass)`, ...empty),
    post: and(tzOk, ...full),
    testPre: and(tzOk, ...full),
    rollback: sd.units.slice().reverse().map((u) => `DELETE FROM ${S}.${q(u.tbl)} x WHERE ${u.pred};`).join('\n') + '\n',
  })
  prev = sd.id
}

const seqSql = doc.sequences.filter((s) => sequences[s.name] != null).map((s) => `SELECT setval('${S}.${s.name}', ${sequences[s.name]}, true);`)
const tablesList = doc.tables.map((t) => t.name)
const countsAll = SHIP_TABLES.map((t) => `(select count(*) from ${S}."${t.name}") = ${expectedRows[t.name]}`)
const idxPost = and(`(${fpExpr(['columns', 'constraints', 'indexes', 'policies', 'sequences', 'tables'])})`, ...countsAll)
addSqlStep({
  id: 'indexes-fks', deps: [prev], timeout: 900,
  sql: lines(...seqSql, '', postLoadSql(doc).trim(), '', ...tablesList.map((t) => `ANALYZE ${S}.${q(t)};`)),
  pre: and(PRE_BASE, ...countsAll, `not exists (select 1 from pg_constraint k join pg_class c on c.oid = k.conrelid where c.relnamespace = '${S}'::regnamespace and k.contype = 'f')`),
  post: idxPost,
  testPre: idxPost,
  rollback: lines(...doc.tables.flatMap((t) => t.constraints.filter((c) => c.type === 'f').map((k) => `ALTER TABLE ${S}.${q(t.name)} DROP CONSTRAINT IF EXISTS ${q(k.name)};`)), ...doc.tables.flatMap((t) => t.indexes.map((i) => `DROP INDEX IF EXISTS ${S}.${q(i.name)};`))),
  note: 'sequences are set to the TEST allocation point; foreign keys are validated against the loaded data',
})
const allFp = `(${fpExpr(Object.keys(fingerprint).sort())})`
addSqlStep({
  id: 'views-functions', deps: ['indexes-fks'], privileged: true, timeout: 120,
  sql: viewsAndFunctionsSql(doc),
  pre: and(PRE_BASE, `not exists (select 1 from pg_class c where c.relnamespace = '${S}'::regnamespace and c.relkind = 'v')`, `not exists (select 1 from pg_proc p where p.pronamespace = '${S}'::regnamespace)`),
  post: allFp,
  testPre: allFp,
  rollback: lines(...doc.views.map((v) => `DROP VIEW IF EXISTS ${S}.${q(v.name)} CASCADE;`), ...doc.functions.map((f) => `DROP FUNCTION IF EXISTS ${S}.${q(f.name)}(${f.args});`)),
})
const grantPost = and(`pg_has_role('${PRODUCTION_PUBLIC_LOGIN}', 'dpg_catalog_runtime', 'SET') and not pg_has_role('${PRODUCTION_PUBLIC_LOGIN}', 'dpg_catalog_runtime', 'USAGE')`,
  `exists (select 1 from pg_auth_members m join pg_roles g on g.oid = m.roleid where g.rolname = 'dpg_catalog_runtime' and m.member = (select oid from pg_roles where rolname = '${PRODUCTION_PUBLIC_LOGIN}') and m.set_option and not m.inherit_option and not m.admin_option)`,
  `not pg_has_role('${PRODUCTION_PUBLIC_LOGIN}', 'dpg_catalog_rw', 'MEMBER') and not pg_has_role('${PRODUCTION_PUBLIC_LOGIN}', 'dpg_catalog_ro', 'USAGE')`)
addSqlStep({
  id: 'runtime-grant', deps: ['views-functions'], privileged: true, timeout: 60,
  sql: runtimeGrantSql(),
  pre: and(PRE_BASE, `(select count(*) = 12 from pg_class where relnamespace = '${S}'::regnamespace and relkind = 'v')`, `not pg_has_role('${PRODUCTION_PUBLIC_LOGIN}', 'dpg_catalog_runtime', 'MEMBER')`),
  post: grantPost,
  testPre: and(`pg_has_role('${TEST_LOGIN}', '${TEST_RUNTIME_ROLE}', 'SET')`, `not pg_has_role('${TEST_LOGIN}', '${TEST_RUNTIME_ROLE}', 'USAGE')`),
  rollback: runtimeRevokeSql(),
  note: 'the only change to the existing Public login: a SET-only membership that cannot inherit any Catalogue privilege',
})

// Blog read path (read-only Production finding 2026-12-08): the Clean Public Blog queries run as the public login itself (withPublicLogin), and that login has
// no privilege on dpg_app.blog_*. Smallest fix: column-level SELECT (only the columns the Clean Public Blog reads) on the two tables. No table-level grant, no
// write/CREATE privilege (the Public identity proofs still hold). The existing canonical Public reads the Blog as dpg_runtime and is unaffected. TEST is a no-op.
const BLOG_COLS = { blog_posts: ['id', 'title', 'slug', 'excerpt', 'content', 'category_id', 'thumbnail_url', 'cover_image_url', 'reading_time', 'status', 'published_at', 'author_name'], blog_categories: ['id', 'name', 'slug', 'is_active'] }
const blogGrant = Object.entries(BLOG_COLS).map(([t, c]) => `GRANT SELECT (${c.map(q).join(', ')}) ON dpg_app.${q(t)} TO ${q(PRODUCTION_PUBLIC_LOGIN)};`)
const blogRevoke = Object.entries(BLOG_COLS).map(([t, c]) => `REVOKE SELECT (${c.map(q).join(', ')}) ON dpg_app.${q(t)} FROM ${q(PRODUCTION_PUBLIC_LOGIN)};`)
const blogHas = (t, c, want) => `${want ? '' : 'not '}has_column_privilege('${PRODUCTION_PUBLIC_LOGIN}', 'dpg_app.${t}', '${c}', 'SELECT')`
const blogAll = (want) => Object.entries(BLOG_COLS).flatMap(([t, cols]) => cols.map((c) => blogHas(t, c, want))).join('\n  and ')
addSqlStep({
  id: 'blog-read-grant', deps: ['runtime-grant'], privileged: true, timeout: 60,
  sql: lines(...blogGrant),
  pre: and(PRE_BASE, `not has_any_column_privilege('${PRODUCTION_PUBLIC_LOGIN}', 'dpg_app.blog_posts', 'SELECT') and not has_any_column_privilege('${PRODUCTION_PUBLIC_LOGIN}', 'dpg_app.blog_categories', 'SELECT')`),
  post: and(blogAll(true), `not has_table_privilege('${PRODUCTION_PUBLIC_LOGIN}', 'dpg_app.blog_posts', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')`, `not has_any_column_privilege('${PRODUCTION_PUBLIC_LOGIN}', 'dpg_app.blog_posts', 'INSERT,UPDATE,REFERENCES')`, `not has_any_column_privilege('${PRODUCTION_PUBLIC_LOGIN}', 'dpg_app.blog_categories', 'INSERT,UPDATE,REFERENCES')`, `not has_column_privilege('${PRODUCTION_PUBLIC_LOGIN}', 'dpg_app.blog_posts', 'seo_keywords', 'SELECT')`),
  testPre: 'true',
  rollback: lines(...blogRevoke),
  note: 'column-level SELECT on the Blog columns the Clean Public reads; the only privilege on dpg_app the public login gains; TEST is a no-op (TEST Blog stays a reported data-contract gap)',
})

// ---------- finalise: capacity numbers, plan.json
const totalGrowthBytes = totalGrowth()
for (const [name, text] of files) files.set(name, text.replaceAll('__TOTAL_GROWTH__', String(totalGrowthBytes)))

// covers = every full-scope file between the LIVE Production source SHA (x-dpg-source-sha of https://www.dongphugia.vn/api/health, read 2026-12-08) and
// this checkout that is not inside the plan folder. coverageGaps() in plan.mjs refuses anything uncovered; non-coverable paths are a hard error here.
const LIVE_SHA = arg('--live-sha') ?? 'ee567a7437f455076e60fc11d11ea39a5c896749'
const COVERABLE = [/^supabase\/functions\//, /(^|\/)wrangler[^/]*\.jsonc?$/, /^scripts\/(m6|db|migration)\//]
const scope = classifyLane(changedPaths(LIVE_SHA, execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()))
const covers = []
for (const [category, list] of Object.entries(scope.categories)) {
  for (const f of list) {
    if (f.startsWith(`release/plans/${PLAN_ID}/`)) continue
    if (!COVERABLE.some((re) => re.test(f))) throw new Error(`SCOPE_NOT_COVERABLE:${category}:${f}`)
    covers.push(f)
  }
}
covers.sort()
const plan = {
  schema: 1, id: PLAN_ID, issue: 670,
  title: 'Production Catalogue release: admin-api function + combined Worker at the candidate SHA, the internal database ceiling 350 -> 400 MiB (Owner decision A), then the additive dpg_catalog namespace (29 tables, 12 views, 11 read functions, 3 NOLOGIN roles), the pinned TEST snapshot and the SET-only read hop for the existing Public login.',
  covers,
  compatibility: { old_worker_with_new_schema: true, new_worker_with_old_schema: true },
  steps,
}
const outDir = arg('--out') ?? PLAN_DIR
if (process.argv.includes('--check')) { console.log(`steps=${steps.length} files=${files.size} data_steps=${dataSteps.length} total_growth_bytes=${totalGrowthBytes}`); process.exit(0) }
if (existsSync(outDir)) for (const f of readdirSync(outDir)) if (f !== 'README.md') rmSync(path.join(outDir, f))
mkdirSync(outDir, { recursive: true })
for (const [name, text] of files) writeFileSync(path.join(outDir, name), text)
writeFileSync(path.join(outDir, 'plan.json'), JSON.stringify(plan, null, 2) + '\n')

const manifest = {
  schema: 1, plan: PLAN_ID,
  source: { project_ref: 'uybumsnyqpwcidjxmfsv', kind: 'TEST (read-only export)', exported_on: '2026-12-08' },
  tables: Object.fromEntries(SHIP_TABLES.map((t) => [t.name, { rows: expectedRows[t.name], chunks: (byTable.get(t.name) ?? []).map((c) => ({ rows: c.n, first: c.first, last: c.last, md5: c.md5 })) }])),
  schema_only_tables: ['change_log', 'patch', 'patch_row', 'import_stage', 'legacy_export_stage'],
  total_rows: Object.values(expectedRows).reduce((a, b) => a + b, 0),
  fingerprint,
  sequences,
  steps: steps.filter((s) => s.type === 'sql').map((s) => ({ id: s.id, files: Object.fromEntries([s.sql, s.precheck, s.postcheck, s.rollback.sql].filter(Boolean).map((f) => [f, { bytes: Buffer.byteLength(files.get(f)), sha256: sha256(files.get(f)) }])) })),
  live_sha: LIVE_SHA,
  covers,
  capacity: { database_bytes_now: capacity.database_bytes_now ?? null, measured_growth_bytes: capacity.measured_total_growth_bytes ?? null, required_ceiling_bytes_minimum: capacity.required_ceiling_bytes_minimum ?? null, ceiling_bytes: 419430400, previous_ceiling_bytes: 367001600, min_headroom_bytes: MIN_HEADROOM, planned_growth_bytes: totalGrowthBytes },
  table_digests_at_export: tableDigests,
}
writeFileSync(path.join(ROOT, 'release/prod-ca/manifest.json'), JSON.stringify(manifest, null, 1) + '\n')
console.log(`steps=${steps.length} files=${files.size} data_steps=${dataSteps.length} rows=${manifest.total_rows} total_growth_bytes=${totalGrowthBytes}`)
