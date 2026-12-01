import { describe, it, expect } from 'vitest'
import { evaluate, REPOS } from './repo-access-probe.mjs'

const ok = (priv, extra = {}) => ({ meta: 200, private: priv, branches: 200, branch_count: 3, contents: 200, root_entries: 5, ...extra })
const base = () => ({ repos: { web: ok(false), design: ok(true), archive: ok(true, { write: 201 }) }, neg_user: 403 })
const by = (rows, repo, check) => rows.find((r) => r.repo === repo && r.check === check)?.result

describe('D09 cross-repository access probe', () => {
  it('all PASS for the intended configuration', () => {
    expect(evaluate({ agent: 'claude', results: base() }).every((r) => r.result === 'PASS')).toBe(true)
  })
  it('design is never written to (Project 04.1 HOLD) and archive must be writable', () => {
    const rows = evaluate({ agent: 'codex', results: base() })
    expect(rows.find((r) => r.repo === 'design' && r.check === 'write_not_attempted').detail).toMatch(/HOLD/)
    expect(by(rows, 'archive', 'write_record')).toBe('PASS')
    const r = base(); r.repos.archive.write = 403
    expect(by(evaluate({ agent: 'codex', results: r }), 'archive', 'write_record')).toBe('FAIL')
  })
  it('FAIL when a repository is unreachable, or a private repo is public, or the token can act on the account', () => {
    let r = base(); r.repos.design.meta = 404
    expect(by(evaluate({ agent: 'x', results: r }), 'design', 'repo_metadata')).toBe('FAIL')
    r = base(); r.repos.archive.private = false
    expect(by(evaluate({ agent: 'x', results: r }), 'archive', 'is_private_expected')).toBe('FAIL')
    r = base(); r.neg_user = 200
    expect(by(evaluate({ agent: 'x', results: r }), 'account', 'user_endpoint_denied')).toBe('FAIL')
  })
  it('covers exactly the three project repositories', () => {
    expect(Object.values(REPOS)).toEqual(['dongphugia-web', 'dongphugia-design', 'dongphugia-governance-archive'])
  })
  it('the probe never performs a privileged action as a negative test', async () => {
    const { readFileSync } = await import('node:fs')
    expect(readFileSync('scripts/governance/repo-access-probe.mjs', 'utf8')).not.toMatch(/method: 'POST', body: \{ name:/)
  })
})
