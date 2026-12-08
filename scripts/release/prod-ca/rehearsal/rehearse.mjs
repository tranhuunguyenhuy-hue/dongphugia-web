#!/usr/bin/env node
// Local isolated rehearsal of release plan prod-ca-catalogue with the REAL executor (scripts/release/plan-sql.mjs, environment "ci",
// loopback PostgreSQL only). Sequence: check → apply every step in DAG order (timings + size growth) → idempotent re-apply →
// reverse rollback of every step → check again (clean) → apply again. Writes release/prod-ca/evidence/rehearsal.json.
import { writeFileSync } from 'node:fs'
import pg from 'pg'
import { loadPlan } from '../../plan.mjs'
import { checkPlan, executeStep } from '../../plan-sql.mjs'

const url = process.env.REHEARSAL_DATABASE_URL
if (!url || !/@(127\.0\.0\.1|localhost)[:/]/.test(url)) { console.error('REHEARSAL_DATABASE_URL must be a loopback database'); process.exit(2) }
const root = process.cwd(), planId = 'prod-ca-catalogue', sourceSha = (process.env.REHEARSAL_SHA ?? 'c'.repeat(40))
const L = loadPlan(root, planId)
const base = { root, environment: 'ci', planId, expectedDigest: L.digest, databaseUrl: url, sourceSha }
const size = async () => { const c = new pg.Client({ connectionString: url }); await c.connect(); try { return Number((await c.query('select pg_database_size(current_database()) b')).rows[0].b) } finally { await c.end() } }
const out = { plan_digest: L.digest, started: new Date().toISOString(), phases: [] }
const ids = L.plan.steps.filter((s) => s.type === 'sql').map((s) => s.id)
const run = async (label, mode, order) => {
  const rows = []
  for (const stepId of order) {
    const t0 = Date.now(), s0 = await size()
    const r = await executeStep({ ...base, stepId, mode, runId: `${label}-${stepId}` })
    rows.push({ step: stepId, result: r.result, seconds: +((Date.now() - t0) / 1000).toFixed(1), size_delta_bytes: (await size()) - s0 })
    console.log(label, stepId, r.result, rows.at(-1).seconds + 's', rows.at(-1).size_delta_bytes)
  }
  out.phases.push({ label, mode, steps: rows })
}
const s0 = await size(); out.size_before_bytes = s0
const chk = await checkPlan(base); out.phases.push({ label: 'check-initial', steps: chk.steps }); console.log('check-initial', chk.steps.map((s) => s.result).join(','))
await run('apply', 'apply', ids)
out.size_after_apply_bytes = await size(); out.catalogue_growth_bytes = out.size_after_apply_bytes - s0
const chk2 = await checkPlan(base); out.phases.push({ label: 'check-applied', steps: chk2.steps }); console.log('check-applied', [...new Set(chk2.steps.map((s) => s.result))].join(','))
await run('reapply', 'apply', ids)
await run('rollback', 'rollback', [...ids].reverse())
out.size_after_rollback_bytes = await size()
const chk3 = await checkPlan(base); out.phases.push({ label: 'check-after-rollback', steps: chk3.steps }); console.log('check-after-rollback', [...new Set(chk3.steps.map((s) => s.result))].join(','))
await run('apply-again', 'apply', ids)
out.finished = new Date().toISOString()
writeFileSync('release/prod-ca/evidence/rehearsal.json', JSON.stringify(out, null, 1) + '\n')
console.log('REHEARSAL_OK growth_bytes=', out.catalogue_growth_bytes)
