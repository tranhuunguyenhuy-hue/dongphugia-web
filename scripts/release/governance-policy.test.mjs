import { describe, it, expect } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AGENT_BOTS, LEGACY, backupWaived, isAgentAppComment, isAllowedReleaseActor, isReleaseAuthorComment, loadPolicy, parsePolicy } from './governance-policy.mjs'
import { evaluateGo } from './go-evidence.mjs'
import { evaluateTrigger } from './trigger-gate.mjs'
import { OWNER, DEFAULT_REPOSITORY as REPO } from './lib.mjs'

const AUTO = parsePolicy({ schema: 1, mode: 'autonomous', backup_gate: 'waived-d09' })
const BOT_IDS = { 'dongphugia-claude-agent': 362957096, 'dongphugia-codex-agent': 362965348 }
const bot = (slug, over = {}) => ({ user: { login: `${slug}[bot]`, type: 'Bot', id: BOT_IDS[slug] ?? 1 }, performed_via_github_app: { slug }, author_association: 'NONE', ...over })
const owner = { user: { login: OWNER, type: 'User' }, author_association: 'OWNER' }

describe('#535 governance policy', () => {
  it('parses only exact values; anything else is legacy (fail closed)', () => {
    expect(parsePolicy({ schema: 1, mode: 'autonomous', backup_gate: 'waived-d09' })).toEqual({ mode: 'autonomous', backupGate: 'waived-d09', stepApproval: 'separate-directive' })
    for (const bad of [null, {}, { schema: 2, mode: 'autonomous', backup_gate: 'required' }, { schema: 1, mode: 'AUTONOMOUS', backup_gate: 'required' },
      { schema: 1, mode: 'autonomous', backup_gate: 'off' }]) expect(parsePolicy(bad)).toEqual(LEGACY)
  })
  it('loads from the repository file; missing or corrupt file = legacy', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gov-'))
    expect(loadPolicy(dir)).toEqual(LEGACY)
    mkdirSync(join(dir, 'release'))
    writeFileSync(join(dir, 'release/governance-policy.json'), '{oops')
    expect(loadPolicy(dir)).toEqual(LEGACY)
    writeFileSync(join(dir, 'release/governance-policy.json'), JSON.stringify({ schema: 1, mode: 'autonomous', backup_gate: 'required' }))
    expect(loadPolicy(dir)).toEqual({ mode: 'autonomous', backupGate: 'required', stepApproval: 'separate-directive' })
    // The committed policy is the stage-1 activation of #535 (D02/D09). Reverting to legacy is a one-file PR.
    expect(loadPolicy()).toEqual({ mode: 'autonomous', backupGate: 'waived-d09', stepApproval: 'automated' })
  })
  it('agent App comment requires login, Bot type and performing App to match', () => {
    expect(isAgentAppComment(bot('dongphugia-claude-agent'))).toBe(true)
    expect(isAgentAppComment(bot('dongphugia-codex-agent'))).toBe(true)
    expect(isAgentAppComment(bot('dongphugia-claude-agent', { performed_via_github_app: { slug: 'evil' } }))).toBe(false)
    expect(isAgentAppComment(bot('dongphugia-claude-agent', { user: { login: 'dongphugia-claude-agent[bot]', type: 'User' } }))).toBe(false)
    expect(isAgentAppComment(bot('chatgpt-codex-connector'))).toBe(false)
    expect(isAgentAppComment(bot('github-actions'))).toBe(false)
    // #532: a workflow token may not receive performed_via_github_app; the Bot account, exact login and immutable id still identify the App
    expect(isAgentAppComment(bot('dongphugia-claude-agent', { performed_via_github_app: null }))).toBe(true)
    expect(isAgentAppComment(bot('dongphugia-codex-agent', { performed_via_github_app: undefined }))).toBe(true)
    expect(isAgentAppComment(bot('dongphugia-claude-agent', { user: { login: 'dongphugia-claude-agent[bot]', type: 'Bot', id: 362965348 } }))).toBe(false)
    expect(isAgentAppComment(bot('dongphugia-claude-agent', { user: { login: 'dongphugia-claude-agent[bot]', type: 'Bot' }, performed_via_github_app: null }))).toBe(false)
  })
  it('authors and actors: Owner always; agent Apps only when autonomous', () => {
    expect(isReleaseAuthorComment(owner, LEGACY)).toBe(true)
    expect(isReleaseAuthorComment(bot('dongphugia-codex-agent'), LEGACY)).toBe(false)
    expect(isReleaseAuthorComment(bot('dongphugia-codex-agent'), AUTO)).toBe(true)
    for (const a of AGENT_BOTS) { expect(isAllowedReleaseActor(a, LEGACY)).toBe(false); expect(isAllowedReleaseActor(a, AUTO)).toBe(true) }
    expect(isAllowedReleaseActor(OWNER, LEGACY)).toBe(true)
    expect(isAllowedReleaseActor('github-actions[bot]', AUTO)).toBe(false)
    expect(isAllowedReleaseActor('someone', AUTO)).toBe(false)
  })
  it('backup waiver only in autonomous + waived-d09', () => {
    expect(backupWaived(LEGACY)).toBe(false)
    expect(backupWaived(parsePolicy({ schema: 1, mode: 'legacy', backup_gate: 'waived-d09' }))).toBe(false)
    expect(backupWaived(parsePolicy({ schema: 1, mode: 'autonomous', backup_gate: 'required' }))).toBe(false)
    expect(backupWaived(AUTO)).toBe(true)
  })
})

// GO evidence with an agent-authored release record (no verify needed: plan-less lane `none` keeps the fixture minimal).
const A = 'a'.repeat(40)
const ISSUE = 532
const url = (id) => `https://github.com/${REPO}/issues/${ISSUE}#issuecomment-${id}`
const QUALITY = { id: 50, path: '.github/workflows/quality.yml', event: 'push', head_branch: 'main', head_sha: A, head_repository: { full_name: REPO }, status: 'completed', conclusion: 'success', created_at: '2026-11-30T08:00:00Z' }
const VERIFY = { id: 101, path: '.github/workflows/m4-production-admin-release.yml', head_sha: A, head_branch: 'main', head_repository: { full_name: REPO }, event: 'workflow_dispatch', status: 'completed', conclusion: 'success', created_at: '2026-11-30T08:01:00Z', updated_at: '2026-11-30T08:02:00Z', display_title: 'M4 verify', jobs: [] }
const comment = (author, body, id = 9001, at = '2026-11-30T09:00:00Z') => ({ ...author, id, body, created_at: at, updated_at: at, html_url: url(id), issue_url: `https://api.github.com/repos/${REPO}/issues/${ISSUE}` })
const input = (c, over = {}) => ({ url: c.html_url, comment: c, issue: { number: ISSUE, state: 'open' }, issueComments: [], m4Runs: [VERIFY], stagingRuns: [], qualityRuns: [QUALITY], candidateSha: A, lane: 'none', fullTouch: {}, flagsChange: '', currentRunId: 999, ...over })

describe('#535 GO evidence under the policy', () => {
  const body = `GO-PROD ${A}\nVERIFY-RUN 101`
  it('legacy: an agent App GO is refused as not the Owner', () => {
    expect(evaluateGo(input(comment(bot('dongphugia-claude-agent'), body))).reasons).toContain('GO_NOT_OWNER_COMMENT')
  })
  it('autonomous: the agent App record passes the author check; a forged bot does not', () => {
    const ok = evaluateGo(input(comment(bot('dongphugia-claude-agent'), body), { policy: AUTO }))
    expect(ok.reasons).not.toContain('GO_NOT_RELEASE_AUTHOR_COMMENT')
    const forged = evaluateGo(input(comment(bot('dongphugia-claude-agent', { performed_via_github_app: { slug: 'x' } }), body), { policy: AUTO }))
    expect(forged.reasons).toContain('GO_NOT_RELEASE_AUTHOR_COMMENT')
  })
  it('autonomous: an Owner NO-GO after the agent record still revokes it (Owner keeps revocation)', () => {
    const go = comment(bot('dongphugia-codex-agent'), body)
    const nogo = comment(owner, `NO-GO ${A}`, 9002, '2026-11-30T09:05:00Z')
    expect(evaluateGo(input(go, { policy: AUTO, issueComments: [nogo] })).reasons).toContain('GO_REVOKED')
  })
  it('autonomous: a NO-GO from a non-author is ignored, from the other agent App it counts', () => {
    const go = comment(bot('dongphugia-codex-agent'), body)
    const stranger = comment({ user: { login: 'x', type: 'User' }, author_association: 'NONE' }, `NO-GO ${A}`, 9003, '2026-11-30T09:05:00Z')
    expect(evaluateGo(input(go, { policy: AUTO, issueComments: [stranger] })).reasons).not.toContain('GO_REVOKED')
    const peer = comment(bot('dongphugia-claude-agent'), `NO-GO ${A}`, 9004, '2026-11-30T09:06:00Z')
    expect(evaluateGo(input(go, { policy: AUTO, issueComments: [peer] })).reasons).toContain('GO_REVOKED')
  })
})

describe('#535 trigger gate under the policy', () => {
  const base = { target: 'm4', event: 'workflow_dispatch', repo: REPO, ref: 'refs/heads/main', githubSha: A, mainHead: A, quality: { state: 'success' }, input: { sha: A, operation: 'verify' } }
  it('agent App dispatch refused in legacy, allowed in autonomous; strangers refused', () => {
    expect(evaluateTrigger({ ...base, actor: 'dongphugia-claude-agent[bot]' })).toMatchObject({ fail: true, reason: 'ACTOR_NOT_ALLOWED' })
    expect(evaluateTrigger({ ...base, actor: 'dongphugia-claude-agent[bot]', policy: AUTO })).toMatchObject({ run: true, mode: 'manual' })
    expect(evaluateTrigger({ ...base, actor: 'random', policy: AUTO })).toMatchObject({ fail: true, reason: 'ACTOR_NOT_ALLOWED' })
    expect(evaluateTrigger({ ...base, actor: OWNER })).toMatchObject({ run: true })
  })
})
