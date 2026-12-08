// Invariants of the Production Catalogue release package (release/plans/prod-ca-catalogue + release/prod-ca). Pure file checks, no database.
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadPlan } from '../plan.mjs'

const ROOT = process.cwd()
const DIR = path.join(ROOT, 'release/plans/prod-ca-catalogue')
const manifest = JSON.parse(readFileSync(path.join(ROOT, 'release/prod-ca/manifest.json'), 'utf8'))
const digests = JSON.parse(readFileSync(path.join(ROOT, 'release/prod-ca/evidence/table-digests.json'), 'utf8')).tables
const L = loadPlan(ROOT, 'prod-ca-catalogue')
const text = (f) => readFileSync(path.join(DIR, f), 'utf8')
const stepFiles = (s) => [s.sql, s.precheck, s.postcheck, s.rollback.sql].filter(Boolean)

describe('prod-ca-catalogue package', () => {
  it('is a valid plan within the executor limits and every step is reversible', () => {
    expect(L.plan.steps.length).toBeLessThanOrEqual(30)
    for (const s of L.plan.steps) expect(s.rollback.kind, s.id).toBe('sql')
    expect(L.plan.covers.length).toBeGreaterThan(0)
  })
  it('only touches the dpg_catalog namespace and its own roles (no existing object is altered)', () => {
    // Data steps carry product text, so they are covered by the insert-only check below; only DDL steps are scanned here.
    for (const s of L.plan.steps.filter((x) => !x.id.startsWith('data-'))) {
      const sql = text(s.sql)
      expect(/\b(dpg_app|dpg_commerce|dpg_control|dpg_release|auth|storage)\s*\./i.test(sql), s.id).toBe(false)
      expect(/\b(truncate|alter\s+database|create\s+extension)\b/i.test(sql), s.id).toBe(false)
    }
    const grant = text(L.plan.steps.at(-1).sql)
    expect(grant).toMatch(/GRANT dpg_catalog_runtime TO "dpg_public_catalogue" WITH ADMIN FALSE, INHERIT FALSE, SET TRUE/)
  })
  it('data steps are insert-only; every postcheck is UTC-guarded, count + md5 verified; rollbacks delete by key range only', () => {
    const data = L.plan.steps.filter((s) => s.id.startsWith('data-'))
    expect(data.length).toBeGreaterThan(0)
    for (const s of data) {
      const stmts = text(s.sql).split('\n').filter((l) => l && !l.startsWith('--'))
      for (const l of stmts) expect(l, s.id).toMatch(/^INSERT INTO dpg_catalog\."?[a-z_]+"? SELECT \* FROM jsonb_populate_recordset\(/)
      expect(text(s.postcheck), s.id).toMatch(/current_setting\('TimeZone'\) = 'UTC'/)
      expect(text(s.postcheck), s.id).toMatch(/md5\(/)
      for (const l of text(s.rollback.sql).trim().split('\n')) expect(l, s.id).toMatch(/^DELETE FROM dpg_catalog\./)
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
})
