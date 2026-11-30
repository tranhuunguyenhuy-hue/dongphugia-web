import { describe, it, expect } from 'vitest'
import { PRESERVE, TARGETS, plan, references } from './credential-cleanup.mjs'

describe('credential cleanup safety', () => {
  it('never targets a recovery key, a recovery pointer or a credential that is still used', () => {
    for (const t of TARGETS) expect(PRESERVE.has(t.name), t.name).toBe(false)
    for (const keep of ['BACKUP_AGE_PRIVATE_KEY', 'B11_RECOVERY_AGE_IDENTITY', 'DIRECT_CHECKPOINT_AGE_IDENTITY', 'DIRECT_VAULT_REPOSITORY', 'M6_OPERATOR_DATABASE_URL']) expect(PRESERVE.has(keep)).toBe(true)
  })
  it('finds secret references in workflow text', () => {
    const r = references({ 'a.yml': 'x: ${{ secrets.FOO }} y: ${{ secrets.BAR_1 }}', 'b.yml': '${{ secrets.FOO }}' })
    expect([...r.get('FOO')].sort()).toEqual(['a.yml', 'b.yml'])
    expect([...r.get('BAR_1')]).toEqual(['a.yml'])
  })
  it('deletes only unreferenced, present, non-preserved targets', () => {
    const targets = [{ scope: 'repo', name: 'A', priority: 'P1' }, { scope: 'repo', name: 'B', priority: 'P1' }, { scope: 'repo', name: 'C', priority: 'P1' }, { scope: 'env', env: 'e', name: 'BACKUP_AGE_PRIVATE_KEY', priority: 'P2' }]
    const rows = plan({ targets, refs: references({ 'w.yml': '${{ secrets.B }}' }), present: new Set(['repo||A', 'repo||B', 'env|e|BACKUP_AGE_PRIVATE_KEY']) })
    expect(rows.map((r) => [r.name, r.decision])).toEqual([['A', 'delete'], ['B', 'refuse-referenced'], ['C', 'skip-absent'], ['BACKUP_AGE_PRIVATE_KEY', 'refuse-preserved']])
  })
  it('a spent workflow does not block, any other reference does', () => {
    const t = [{ scope: 'env', env: 'prod-read-audit', name: 'X', priority: 'P1', spentIn: ['spent.yml'] }]
    const present = new Set(['env|prod-read-audit|X'])
    expect(plan({ targets: t, refs: references({ 'spent.yml': '${{ secrets.X }}' }), present })[0].decision).toBe('delete')
    expect(plan({ targets: t, refs: references({ 'spent.yml': '${{ secrets.X }}', 'live.yml': '${{ secrets.X }}' }), present })[0].decision).toBe('refuse-referenced')
  })
})
