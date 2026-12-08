#!/usr/bin/env node
// Proves the TEST "adopt" behaviour of every SQL step of prod-ca-catalogue on a loopback database shaped like TEST: the Catalogue already exists under TEST's role
// names, the contract says preview_synthetic and the ceiling is still 350 MiB. Each step's precheck/postcheck must pass, its SQL and rollback must change NOTHING,
// and a tampered row must make the data postchecks fail (fail closed). Run after rehearse.mjs on the same database (the plan is then applied).
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import pg from 'pg'
import { loadPlan } from '../../plan.mjs'
import { rollbackSql as ceilingRollback } from '../ceiling.mjs'

const url = process.env.ADOPT_DATABASE_URL ?? process.env.REHEARSAL_DATABASE_URL
if (!/@(127\.0\.0\.1|localhost)[:/]/.test(url ?? '')) throw new Error('loopback only')
const L = loadPlan(process.cwd(), 'prod-ca-catalogue')
const dir = path.join(process.cwd(), 'release/plans/prod-ca-catalogue')
const c = new pg.Client({ connectionString: url }); await c.connect()
const run = (sql) => c.query(sql)
const ok = async (file) => (await c.query(readFileSync(path.join(dir, file), 'utf8'))).rows[0].ok
const fp = readFileSync('release/prod-ca/sql/fingerprint.sql', 'utf8').replace(/^--.*\n/gm, '').trim().replace(/;\s*$/, '')
const state = async () => (await c.query(`with fp as (${fp}) select md5(
  (select string_agg(component || digest, ',' order by component) from fp) || (select string_agg(rolname, ',' order by rolname) from pg_roles where rolname like 'dpg\\_%')
  || (select to_jsonb(t)::text from dpg_control.target_contract t) || (select string_agg(n::text, ',') from (select count(*) n from dpg_catalog.media union all select count(*) from dpg_catalog.sku union all select count(*) from dpg_catalog.price) z)) as h`)).rows[0].h

await run('DROP ROLE IF EXISTS dpg_public_m3_test')
await run('ALTER ROLE dpg_catalog_runtime RENAME TO dpg_catalog_runtime_test')
await run('ALTER ROLE dpg_public_catalogue RENAME TO dpg_public_m3_test')
await run(ceilingRollback()) // TEST keeps the 350 MiB contract
await run("UPDATE dpg_control.target_contract SET environment = 'preview_synthetic'")
const before = await state()
const out = { plan_digest: L.digest, steps: [] }
for (const s of L.plan.steps.filter((x) => x.type === 'sql')) {
  const r = { step: s.id, pre: await ok(s.precheck) }
  await run(readFileSync(path.join(dir, s.sql), 'utf8')); r.post = await ok(s.postcheck)
  await run(readFileSync(path.join(dir, s.rollback.sql), 'utf8')); r.pre_after_rollback = await ok(s.precheck)
  out.steps.push(r)
  if (!(r.pre && r.post && r.pre_after_rollback)) throw new Error(`TEST_ADOPT_FAILED:${s.id}`)
}
out.state_unchanged = (await state()) === before
if (!out.state_unchanged) throw new Error('TEST_ADOPT_CHANGED_STATE')
// fail closed: one drifted row must refuse adoption of the data step that covers it
await run("UPDATE dpg_catalog.brand SET code = code WHERE false")
const firstData = L.plan.steps.find((x) => x.id === 'data-01')
await run('BEGIN'); await run("DELETE FROM dpg_catalog.price WHERE sku_id = (SELECT min(sku_id) FROM dpg_catalog.price)")
const dataSteps = L.plan.steps.filter((x) => /^data-/.test(x.id))
const refused = []
for (const s of dataSteps) refused.push(!(await ok(s.postcheck)))
await run('ROLLBACK')
out.drift_refused_by_steps = dataSteps.filter((_, i) => refused[i]).map((s) => s.id)
if (!out.drift_refused_by_steps.length) throw new Error('TEST_ADOPT_DRIFT_NOT_DETECTED')
await c.end()
writeFileSync('release/prod-ca/evidence/test-adopt.json', JSON.stringify(out, null, 1) + '\n')
console.log('TEST_ADOPT_OK', out.steps.length, 'steps; drift refused by', out.drift_refused_by_steps.join(','))
