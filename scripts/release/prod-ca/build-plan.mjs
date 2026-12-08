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

const ROOT = process.cwd()
const EV = path.join(ROOT, 'release/prod-ca/evidence')
const PLAN_DIR = path.join(ROOT, 'release/plans', PLAN_ID)
const S = 'dpg_catalog'
const STEP_BYTES_CAP = 3_300_000 // row text per data step (the executor reads the whole file; 900 s statement timeout is the plan limit)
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
function addStep({ id, deps = [], sql, pre, post, rollback, privileged = false, destructive = false, timeout = 120, note }) {
  seq += 1
  const n = String(seq).padStart(3, '0')
  const base = `${n}-${id}`
  put(`${base}.sql`, sql); put(`${base}.pre.sql`, pre); put(`${base}.post.sql`, post)
  if (rollback) put(`${base}.rollback.sql`, rollback)
  const step = { id, type: 'sql', depends_on: deps, sql: `${base}.sql`, precheck: `${base}.pre.sql`, postcheck: `${base}.post.sql`,
    rollback: rollback ? { kind: 'sql', sql: `${base}.rollback.sql` } : { kind: 'forward-fix', note: note ?? 'forward-fix only' } }
  if (privileged) step.privileged = true
  if (destructive) step.destructive = true
  if (timeout !== 60) step.statement_timeout_s = timeout
  if (note && rollback) step.note = note
  steps.push(step)
  return id
}

// ---------- shared check fragments (every check is ONE read-only query returning a boolean column `ok`)
const headroom = (bytes) => `(select pg_database_size(current_database()) + ${bytes} + ${MIN_HEADROOM} <= t.hard_database_ceiling_bytes from dpg_control.target_contract t limit 1)`
const tzOk = `current_setting('TimeZone') = 'UTC'`
const fpCheck = (components) => {
  const vals = components.map((c) => `('${c}', '${fingerprint[c].md5}', ${fingerprint[c].items})`).join(', ')
  return `with fp as (${fpSql.replace(/;\s*$/, '')})\nselect (select count(*) from fp join (values ${vals}) v(component, digest, items) on v.component = fp.component and v.digest = fp.digest and v.items = fp.item_count) = ${components.length} as ok`
}
const exists = (rel) => `to_regclass('${S}.${rel}') is not null`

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
// pack in foreign-key order
const dataSteps = []
for (const u of units) {
  const cur = dataSteps.at(-1)
  if (cur && cur.bytes + u.bytes <= STEP_BYTES_CAP) { cur.units.push(u); cur.bytes += u.bytes } else dataSteps.push({ units: [u], bytes: u.bytes })
}
const growthBytes = (sd) => Math.ceil(capacity.step_growth_bytes?.[sd.id] ?? sd.bytes * 1.3)
const totalGrowth = () => dataSteps.reduce((a, sd) => a + growthBytes(sd), 0) + (capacity.post_load_growth_bytes ?? 22 * 1024 * 1024)

// ---------- steps
const dollar = (s) => { let tag = 'pc'; let i = 0; while (s.includes(`$${tag}$`)) tag = `pc${(i += 1)}`; return tag }
const PRE_BASE = `(select count(*) = 1 from dpg_control.target_contract) and ${tzOk}`

addStep({
  id: 'roles-schema', privileged: true, timeout: 60,
  sql: rolesAndSchemaSql(doc),
  pre: lines(`select ${PRE_BASE}`, `  and not exists (select 1 from pg_namespace where nspname = '${S}')`,
    `  and not exists (select 1 from pg_roles where rolname in ('dpg_catalog_ro', 'dpg_catalog_rw', 'dpg_catalog_runtime'))`,
    `  and exists (select 1 from pg_roles where rolname = '${PRODUCTION_PUBLIC_LOGIN}' and rolcanlogin and not rolsuper and not rolcreaterole and not rolbypassrls and not rolinherit)`,
    `  and (select rolcreaterole or rolsuper from pg_roles where rolname = current_user)`,
    `  and not exists (select 1 from pg_default_acl d where d.defaclnamespace = 0 and d.defaclrole = (select oid from pg_roles where rolname = current_user))`,
    `  and ${headroom('__TOTAL_GROWTH__')} as ok`),
  post: lines(`select exists (select 1 from pg_namespace where nspname = '${S}')`,
    `  and (select count(*) = 3 from pg_roles where rolname in ('dpg_catalog_ro', 'dpg_catalog_rw', 'dpg_catalog_runtime') and not rolcanlogin and not rolsuper and not rolcreaterole and not rolcreatedb and not rolbypassrls and not rolreplication and not rolinherit)`,
    `  and pg_has_role('dpg_catalog_runtime', 'dpg_catalog_ro', 'SET') and not pg_has_role('dpg_catalog_runtime', 'dpg_catalog_ro', 'USAGE')`,
    `  and not exists (select 1 from pg_auth_members m join pg_roles g on g.oid = m.roleid where g.rolname in ('dpg_catalog_ro', 'dpg_catalog_rw') and m.member = (select oid from pg_roles where rolname = '${PRODUCTION_PUBLIC_LOGIN}')) as ok`),
  rollback: lines(`DROP SCHEMA IF EXISTS ${S} CASCADE;`, 'DROP ROLE IF EXISTS dpg_catalog_runtime;', 'DROP ROLE IF EXISTS dpg_catalog_ro;', 'DROP ROLE IF EXISTS dpg_catalog_rw;'),
  note: 'additive: creates the dpg_catalog schema and three NOLOGIN roles; touches no existing object',
})
addStep({
  id: 'tables', deps: ['roles-schema'], privileged: true, timeout: 120,
  sql: tablesSql(doc),
  pre: lines(`select ${PRE_BASE}`, `  and exists (select 1 from pg_namespace where nspname = '${S}')`, `  and not exists (select 1 from pg_class c where c.relnamespace = '${S}'::regnamespace) as ok`),
  post: fpCheck(['columns', 'policies', 'sequences', 'tables']).replace(/ as ok$/, `\n  and (select count(*) from pg_class c where c.relnamespace = '${S}'::regnamespace and c.relkind = 'r') = ${doc.tables.length} as ok`),
  rollback: lines(...doc.tables.map((t) => `DROP TABLE IF EXISTS ${S}.${q(t.name)} CASCADE;`), ...doc.sequences.map((s) => `DROP SEQUENCE IF EXISTS ${S}.${q(s.name)};`)),
})

let prev = 'tables'
dataSteps.forEach((sd, i) => {
  sd.id = `data-${String(i + 1).padStart(2, '0')}`
  const ins = sd.units.map((u) => {
    const body = `[${u.rows.join(',')}]`
    const tag = dollar(body)
    return `INSERT INTO ${S}.${q(u.tbl)} SELECT * FROM jsonb_populate_recordset(NULL::${S}.${q(u.tbl)}, $${tag}$${body}$${tag}$::jsonb);`
  })
  const head = lines(`-- ${sd.id}: ${sd.units.map((u) => `${u.tbl} ${u.n} rows${u.pred === 'true' ? '' : ` [${u.first.join(',')}..${u.last.join(',')}]`}`).join('; ')}`,
    '-- Rows are the pinned TEST snapshot (top-level NULL keys omitted); insert-only, one transaction.')
  const empty = sd.units.map((u) => `${unitCount(u)} = 0`).join('\n  and ')
  const full = sd.units.map((u) => `${unitCount(u)} = ${u.n}\n  and ${unitMd5(u)} = '${u.md5}'`).join('\n  and ')
  addStep({
    id: sd.id, deps: [prev], timeout: 600,
    sql: head + ins.join('\n') + '\n',
    pre: lines(`select ${PRE_BASE}`, `  and ${headroom(growthBytes(sd))}`, `  and exists (select 1 from pg_class where oid = '${S}.${sd.units[0].tbl}'::regclass)`, `  and ${empty} as ok`),
    post: lines(`select ${tzOk}`, `  and ${full} as ok`),
    rollback: sd.units.slice().reverse().map((u) => `DELETE FROM ${S}.${q(u.tbl)} x WHERE ${u.pred};`).join('\n') + '\n',
    destructive: false,
  })
  prev = sd.id
})

const seqSql = doc.sequences.filter((s) => sequences[s.name] != null).map((s) => `SELECT setval('${S}.${s.name}', ${sequences[s.name]}, true);`)
const tablesList = doc.tables.map((t) => t.name)
const countsAll = SHIP_TABLES.map((t) => `(select count(*) from ${S}."${t.name}") = ${expectedRows[t.name]}`)
addStep({
  id: 'indexes-fks', deps: [prev], timeout: 900,
  sql: lines(...seqSql, '', postLoadSql(doc).trim(), '', ...tablesList.map((t) => `ANALYZE ${S}.${q(t)};`)),
  pre: lines(`select ${PRE_BASE}`, `  and ${countsAll.join('\n  and ')}`, `  and not exists (select 1 from pg_constraint k join pg_class c on c.oid = k.conrelid where c.relnamespace = '${S}'::regnamespace and k.contype = 'f') as ok`),
  post: lines(fpCheck(['columns', 'constraints', 'indexes', 'policies', 'sequences', 'tables']).replace(/ as ok$/, `\n  and ${countsAll.join('\n  and ')} as ok`)),
  rollback: lines(...doc.tables.flatMap((t) => t.constraints.filter((c) => c.type === 'f').map((k) => `ALTER TABLE ${S}.${q(t.name)} DROP CONSTRAINT IF EXISTS ${q(k.name)};`)), ...doc.tables.flatMap((t) => t.indexes.map((i) => `DROP INDEX IF EXISTS ${S}.${q(i.name)};`))),
  note: 'sequences are set to the TEST allocation point; foreign keys are validated against the loaded data',
})
addStep({
  id: 'views-functions', deps: ['indexes-fks'], privileged: true, timeout: 120,
  sql: viewsAndFunctionsSql(doc),
  pre: lines(`select ${PRE_BASE}`, `  and not exists (select 1 from pg_class c where c.relnamespace = '${S}'::regnamespace and c.relkind = 'v')`, `  and not exists (select 1 from pg_proc p where p.pronamespace = '${S}'::regnamespace) as ok`),
  post: fpCheck(Object.keys(fingerprint).sort()),
  rollback: lines(...doc.views.map((v) => `DROP VIEW IF EXISTS ${S}.${q(v.name)} CASCADE;`), ...doc.functions.map((f) => `DROP FUNCTION IF EXISTS ${S}.${q(f.name)}(${f.args});`)),
})
addStep({
  id: 'runtime-grant', deps: ['views-functions'], privileged: true, timeout: 60,
  sql: runtimeGrantSql(),
  pre: lines(`select ${PRE_BASE}`, `  and (select count(*) = 12 from pg_class where relnamespace = '${S}'::regnamespace and relkind = 'v')`,
    `  and not pg_has_role('${PRODUCTION_PUBLIC_LOGIN}', 'dpg_catalog_runtime', 'MEMBER') as ok`),
  post: lines(`select pg_has_role('${PRODUCTION_PUBLIC_LOGIN}', 'dpg_catalog_runtime', 'SET') and not pg_has_role('${PRODUCTION_PUBLIC_LOGIN}', 'dpg_catalog_runtime', 'USAGE')`,
    `  and exists (select 1 from pg_auth_members m join pg_roles g on g.oid = m.roleid where g.rolname = 'dpg_catalog_runtime' and m.member = (select oid from pg_roles where rolname = '${PRODUCTION_PUBLIC_LOGIN}') and m.set_option and not m.inherit_option and not m.admin_option)`,
    `  and not pg_has_role('${PRODUCTION_PUBLIC_LOGIN}', 'dpg_catalog_rw', 'MEMBER') and not pg_has_role('${PRODUCTION_PUBLIC_LOGIN}', 'dpg_catalog_ro', 'USAGE') as ok`),
  rollback: runtimeRevokeSql(),
  note: 'the only change to the existing Public login: a SET-only membership that cannot inherit any Catalogue privilege',
})

// ---------- finalise: capacity numbers, plan.json
const totalGrowthBytes = totalGrowth()
for (const [name, text] of files) files.set(name, text.replaceAll('__TOTAL_GROWTH__', String(totalGrowthBytes)))

const covers = readJson(path.join(ROOT, 'release/plans/test-p06b-pdp-parity/plan.json')).covers
const plan = {
  schema: 1, id: PLAN_ID, issue: 670,
  title: 'Production Catalogue: additive dpg_catalog namespace (29 tables, 12 views, 11 read functions, 3 NOLOGIN roles), the pinned TEST snapshot, and the SET-only read hop for the existing Public login. Nothing existing is altered.',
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
  steps: steps.map((s) => ({ id: s.id, files: Object.fromEntries([s.sql, s.precheck, s.postcheck, s.rollback.sql].filter(Boolean).map((f) => [f, { bytes: Buffer.byteLength(files.get(f)), sha256: sha256(files.get(f)) }])) })),
  capacity: { database_bytes_now: capacity.database_bytes_now ?? null, measured_growth_bytes: capacity.measured_total_growth_bytes ?? null, required_ceiling_bytes_minimum: capacity.required_ceiling_bytes_minimum ?? null, ceiling_bytes: 367001600, min_headroom_bytes: MIN_HEADROOM, planned_growth_bytes: totalGrowthBytes },
  table_digests_at_export: tableDigests,
}
writeFileSync(path.join(ROOT, 'release/prod-ca/manifest.json'), JSON.stringify(manifest, null, 1) + '\n')
console.log(`steps=${steps.length} files=${files.size} data_steps=${dataSteps.length} rows=${manifest.total_rows} total_growth_bytes=${totalGrowthBytes}`)
