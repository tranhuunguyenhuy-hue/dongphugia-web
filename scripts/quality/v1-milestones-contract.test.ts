import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const getDoc = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8')
const agents = getDoc('AGENTS.md')
const handbook = getDoc('docs/PROJECT.md')
const claude = getDoc('CLAUDE.md')
const prodDb = getDoc('docs/deploy/postgresql-production-adoption-contract.md')
const cloudflare = getDoc('docs/deploy/cloudflare-fixed-preview-production.md')

describe('V1 post-M5 agent delivery authority', () => {
  it('uses one shared policy with issue-scoped authority and preserves PostgreSQL Public reads and rollback', () => {
    for (const v of [
      '#306',
      'Governance v2.0 Manual Mode ACTIVE',
      'D08 automated coordination is SUSPENDED',
      'D01–D07 and D09 remain in force',
      'The Owner manually opens one session per task',
      'Work only on the explicitly assigned task',
      'agent-task.md',
      'serialized',
      'self-merges when every objective gate passes',
      'Owner withdrawals always win',
      'Self-merge never permits bypassing CI',
    ]) {
      expect(agents).toContain(v)
    }
    expect(prodDb).toContain('Public database read path')
    expect(prodDb).toContain('snapshot')
    expect(prodDb).toContain('read-only')
    expect(handbook).toContain('#311')
    expect(agents).toContain('Merged is not deployed')
    expect(agents).toContain('No duplicate manual progress record')
    expect(claude.trim()).toBe('@AGENTS.md')
  })

  it('uses one fixed named Preview inside Production Worker with isolated Admin', () => {
    expect(cloudflare).toContain('Preview `staging`')
    expect(cloudflare).toContain('dongphugia-v1-public-production')
    expect(cloudflare).toContain('Hyperdrive')
    expect(cloudflare).toContain('separate TEST PostgreSQL')
    // AGENTS.md (docs #707/#718): independent TEST-only staging Worker approved; the old fixed Preview stays Access-protected as historical fallback.
    expect(agents).toContain('independent TEST-only Worker `dongphugia-public-staging` approved and live')
    expect(agents).toContain('old fixed Preview remains Access-protected and historical fallback')
    expect(agents).toContain('No additional Worker/domain without approval')
    expect(agents).toContain('Access on legacy Preview, app Auth on Admin/API in both environments')
  })

  it('preserves data security, evidence and cancellation of old plans', () => {
    expect(agents).toContain('Never touch V2')
    expect(agents).toContain('No destructive data loss')
    expect(handbook).toContain('backup')
    expect(handbook).toContain('deploy/supabase-runtime-security-boundary.md')
    expect(agents).toContain('tlmgudfhsyzayiazuugf')
  })
})
