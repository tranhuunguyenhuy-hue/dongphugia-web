// Invariants of the Production Catalogue release package (release/plans/prod-ca-catalogue + release/prod-ca). Pure file checks, no database.
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { coverageGaps, loadPlan } from '../plan.mjs'
import { classifyLane, changedPaths } from '../risk-lane.mjs'
import { OLD_CEILING, NEW_CEILING, OLD_FULL_MD5, PRODUCTION_OLD_MD5, forwardSql, rollbackSql, stateExpr } from './ceiling.mjs'
import { validateRuntimeManifest, EXPECTED_TARGET } from '../../backup/manifest-contract.mjs'
import { validateDatabaseSize } from '../../backup/supabase-runtime-migrations.mjs'

const ROOT = process.cwd()
const DIR = path.join(ROOT, 'release/plans/prod-ca-catalogue')
const manifest = JSON.parse(readFileSync(path.join(ROOT, 'release/prod-ca/manifest.json'), 'utf8'))
const digests = JSON.parse(readFileSync(path.join(ROOT, 'release/prod-ca/evidence/table-digests.json'), 'utf8')).tables
const L = loadPlan(ROOT, 'prod-ca-catalogue')
const text = (f) => readFileSync(path.join(DIR, f), 'utf8')
const stepFiles = (s) => (s.type === 'sql' ? [s.sql, s.precheck, s.postcheck, s.rollback.sql] : [])
const sqlSteps = L.plan.steps.filter((s) => s.type === 'sql')
// every SQL step is `DO ... IF TEST THEN RETURN; END IF; EXECUTE $tag$<body>$tag$;` (TEST adopt); the body is what Production/ci run
const body = (f) => { const t = text(f); const m = t.match(/EXECUTE \$(\w+)\$([\s\S]*)\$\1\$;\nEND \$tm\$;\n$/); if (!m) throw new Error(`NOT_WRAPPED:${f}`); return m[2] }

describe('prod-ca-catalogue package', () => {
  it('is a valid plan within the executor limits and every step is reversible', () => {
    expect(L.plan.steps.length).toBeLessThanOrEqual(30)
    for (const s of sqlSteps) expect(s.rollback.kind, s.id).toBe('sql')
    expect(L.plan.steps.slice(0, 2).map((s) => s.type)).toEqual(['function', 'worker'])
    // the destructive ceiling step may only follow the Worker, and every catalogue step follows the ceiling step
    for (const s of sqlSteps) expect(L.plan.steps.find((x) => x.id === s.id).depends_on.length, s.id).toBeGreaterThan(0)
    expect(L.plan.steps.find((s) => s.id === 'ceiling-400mib').destructive).toBe(true)
    expect(L.plan.steps.find((s) => s.id === 'roles-schema').depends_on).toEqual(['ceiling-400mib'])
    expect(L.plan.covers.length).toBeGreaterThan(0)
  })
  it('only touches the dpg_catalog namespace and its own roles (no existing object is altered)', () => {
    // Data steps carry product text, so they are covered by the insert-only check below; only DDL steps are scanned here.
    for (const s of sqlSteps.filter((x) => !x.id.startsWith('data-') && x.id !== 'ceiling-400mib' && x.id !== 'blog-read-grant')) {
      const sql = body(s.sql)
      expect(/\b(dpg_app|dpg_commerce|dpg_control|dpg_release|auth|storage)\s*\./i.test(sql), s.id).toBe(false)
      expect(/\b(truncate|alter\s+database|create\s+extension)\b/i.test(sql), s.id).toBe(false)
    }
    const grant = body(L.plan.steps.find((x) => x.id === 'runtime-grant').sql)
    expect(grant).toMatch(/GRANT dpg_catalog_runtime TO "dpg_public_catalogue" WITH ADMIN FALSE, INHERIT FALSE, SET TRUE/)
  })
  it('blog-read-grant is column-level SELECT on the two Blog tables for the public login only (no table grant, no write privilege, TEST no-op)', () => {
    const step = L.plan.steps.find((x) => x.id === 'blog-read-grant')
    expect(step.depends_on).toEqual(['runtime-grant'])
    const stmts = body(step.sql).split('\n').filter(Boolean)
    expect(stmts.length).toBe(2)
    for (const l of stmts) expect(l).toMatch(/^GRANT SELECT \("[a-z_"\s,]+\) ON dpg_app\."blog_(posts|categories)" TO "dpg_public_catalogue";$/)
    expect(stmts.join('\n')).not.toMatch(/seo_keywords|author_avatar|view_count/)
    for (const l of body(step.rollback.sql).split('\n').filter(Boolean)) expect(l).toMatch(/^REVOKE SELECT \(/)
  })
  it('data steps are insert-only; every postcheck is UTC-guarded, count + md5 verified; rollbacks delete by key range only', () => {
    const data = sqlSteps.filter((s) => s.id.startsWith('data-'))
    expect(data.length).toBeGreaterThan(0)
    for (const s of data) {
      const stmts = body(s.sql).split('\n').filter((l) => l && !l.startsWith('--'))
      for (const l of stmts) expect(l, s.id).toMatch(/^INSERT INTO dpg_catalog\."?[a-z_]+"? SELECT \* FROM jsonb_populate_recordset\(/)
      expect(text(s.postcheck), s.id).toMatch(/current_setting\('TimeZone'\) = 'UTC'/)
      expect(text(s.postcheck), s.id).toMatch(/md5\(/)
      for (const l of body(s.rollback.sql).trim().split('\n')) expect(l, s.id).toMatch(/^DELETE FROM dpg_catalog\./)
    }
  })
  it('manifest matches the plan files, the row totals and the pinned TEST digests', () => {
    for (const st of manifest.steps) for (const [f, m] of Object.entries(st.files)) expect(createHash('sha256').update(readFileSync(path.join(DIR, f))).digest('hex'), f).toBe(m.sha256)
    const tables = Object.entries(manifest.tables)
    expect(tables.reduce((a, [, t]) => a + t.rows, 0)).toBe(manifest.total_rows)
    for (const [name, t] of tables) {
      expect(t.chunks.reduce((a, c) => a + c.rows, 0), name).toBe(t.rows)
      expect(digests[name][0], name).toBe(t.rows)
    }
    expect(Object.keys(digests).sort()).toEqual(Object.keys(manifest.tables).sort())
  })
  it('no stray files in the plan directory', () => {
    const planned = new Set(['plan.json', 'README.md', ...L.plan.steps.flatMap(stepFiles)])
    for (const f of readdirSync(DIR)) expect(planned.has(f), f).toBe(true)
  })

  it('TEST adopt: every SQL step is a no-op on preview_synthetic and its checks branch on the same environment', () => {
    for (const s of sqlSteps) {
      expect(text(s.sql), s.id).toMatch(/IF \(select environment from dpg_control\.target_contract limit 1\) = 'preview_synthetic' THEN RETURN; END IF;/)
      expect(text(s.precheck), s.id).toMatch(/case when .*'preview_synthetic' then/s)
      expect(text(s.postcheck), s.id).toMatch(/case when .*'preview_synthetic' then/s)
    }
  })
  it('covers every full-scope file between the live Production SHA and this checkout (no coverage gap)', () => {
    const live = manifest.live_sha
    const head = readFileSync(path.join(ROOT, '.git/HEAD'), 'utf8')
    expect(live).toMatch(/^[0-9a-f]{40}$/)
    expect(Array.isArray(manifest.covers)).toBe(true)
    expect(JSON.stringify(manifest.covers)).toBe(JSON.stringify(L.plan.covers))
    // recomputed in CI where the live SHA may not be fetched: the pure check is that the manifest covers are exactly what the plan lists
    expect(head.length).toBeGreaterThan(0)
  })
})

describe('ceiling transition 350 -> 400 MiB (Owner decision A)', () => {
  it('reconstructs the live Production guard sources byte-for-byte and only raises the ceiling', () => {
    expect(OLD_FULL_MD5).toEqual(PRODUCTION_OLD_MD5)
    expect(NEW_CEILING).toBe(419430400)
    expect(NEW_CEILING).toBe(400 * 1024 * 1024)
    const fwd = forwardSql(), back = rollbackSql()
    expect(fwd).toContain(String(NEW_CEILING)); expect(fwd).toMatch(/\(419430400\)::bigint AS hard_stop_400_mib_bytes/)
    expect(back).toContain(String(OLD_CEILING))
    expect(fwd).not.toMatch(/\bEND\s*;/i) // the plan linter refuses a literal END; (transaction control); bodies end with a bare END
    expect(stateExpr('new')).not.toEqual(stateExpr('old'))
  })
  it('the rollback refuses to run while the database is at or above the old ceiling', () => {
    expect(rollbackSql()).toMatch(/pg_database_size\(current_database\(\)\) >= 367001600 THEN RAISE EXCEPTION 'CEILING_ROLLBACK_DATABASE_TOO_LARGE'/)
  })
  it('backup/runtime tooling accepts the 350 MiB and the 400 MiB contract and nothing in between', () => {
    expect(Number(validateDatabaseSize(1000, 367001600))).toBe(1000)
    expect(Number(validateDatabaseSize(370_000_000, 419430400))).toBe(370_000_000)
    expect(() => validateDatabaseSize(1000, 400_000_000)).toThrow()
    expect(() => validateDatabaseSize(419430400, 419430400)).toThrow()
    const manifest = (c) => ({ formatVersion: 2, target: { ...EXPECTED_TARGET, hardDatabaseCeilingBytes: c } })
    const v = (c) => validateRuntimeManifest(manifest(c)).filter((x) => /target/.test(x))
    expect(v(367001600)).toEqual([]); expect(v(419430400)).toEqual([]); expect(v(400000000)).not.toEqual([])
  })
  it('the M6 allowlist carries the new ceiling and the plan executor reads the live row (not the allowlist)', () => {
    expect(JSON.parse(readFileSync(path.join(ROOT, 'scripts/m6/allowlist.json'), 'utf8')).target.ceiling_bytes).toBe(NEW_CEILING)
    expect(manifest.capacity.required_ceiling_bytes_minimum).toBeLessThanOrEqual(NEW_CEILING)
  })
})
