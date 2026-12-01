import { describe, it, expect, vi } from 'vitest'
import { decide, resolveNativeEvent, REPORT_MARKER } from './dispatch.mjs'
import { plan, run, MARKER } from './apply-decision.mjs'
import { buildEvent } from './dispatch-run.mjs'
import { verifyNativeSession, CLAIM_MARKER, claimStatus, shouldWait, WAIT, listApiItems, claimCommitment, verifyClaimedLease } from './native-verify.mjs'

describe('native verifier GitHub CLI pagination', () => {
  const path = 'repos/example/project/issues/588/comments?per_page=1'

  it('reads rows in page order on gh versions without --slurp and preserves multiline comments', () => {
    const comments = [{ id: 1, body: 'checkpoint\nwith two lines' }, { id: 2, body: 'claim' }]
    const run = vi.fn(() => comments.map((comment) => JSON.stringify(comment)).join('\n') + '\n')

    expect(listApiItems(path, run)).toEqual(comments)
    expect(run).toHaveBeenCalledWith('gh', [
      'api', '--paginate', '--jq', expect.stringContaining('.[] | @json'), path,
    ], expect.objectContaining({ encoding: 'utf8' }))
  })

  it('accepts an empty list and rejects malformed output', () => {
    expect(listApiItems(path, () => '')).toEqual([])
    expect(() => listApiItems(path, () => '{"id":1}\ninvalid')).toThrow(SyntaxError)
  })

  it('propagates a GitHub CLI failure without using partial results', () => {
    const failure = Object.assign(new Error('pagination failed'), { stdout: '{"id":1}\n' })
    expect(() => listApiItems(path, () => { throw failure })).toThrow(failure)
  })
})

const now = '2026-11-30T15:00:00Z'
const OWNER = 'tranhuunguyenhuy-hue'
const BOT = 'dongphugia-claude-agent[bot]'
const CODEX = 'dongphugia-codex-agent[bot]'
const SYNTH = 'test:synthetic'
const cfg = (o = {}) => ({ allowedActors: [OWNER, BOT, CODEX], killSwitch: false, now, ...o })
const ev = (o = {}) => ({ id: 'native:1', name: 'issues', action: 'labeled', label: 'dispatch:claude-test', actor: OWNER, createdAt: '2026-11-30T14:59:00Z', ...o })
const iss = (o = {}) => ({ labels: [SYNTH, 'dispatch:claude-test'], processedEventIds: [], lease: null, attempts: 0, ...o })

describe('native trigger start (TEST) goes through the single dispatcher', () => {
  it('App-originated and Owner-originated events dispatch claude without changing any state label', () => {
    for (const actor of [OWNER, BOT]) expect(decide({ event: ev({ actor }), issue: iss(), config: cfg() })).toEqual({ action: 'dispatch', agent: 'claude', reason: 'native_trigger_test', native: true })
  })
  const cases = [
    ['forged / unlisted sender', { event: ev({ actor: 'mallory' }) }, 'actor_not_allowed'],
    ['replayed event id', { issue: iss({ processedEventIds: ['native:1'] }) }, 'duplicate_event'],
    ['stale event', { event: ev({ createdAt: '2026-11-30T13:00:00Z' }) }, 'stale_event'],
    ['HOLD', { issue: iss({ labels: [SYNTH, 'dispatch:claude-test', 'state:HOLD'] }) }, 'hold'],
    ['ops:stop', { issue: iss({ labels: [SYNTH, 'dispatch:claude-test', 'ops:stop'] }) }, 'kill_switch'],
    ['kill switch variable', { config: cfg({ killSwitch: true }) }, 'kill_switch'],
    ['live lease (relabel while running)', { issue: iss({ lease: { agent: 'claude', expiresAt: '2026-11-30T15:10:00Z' } }) }, 'lease_held'],
    ['label removed before processing', { issue: iss({ labels: [SYNTH] }) }, 'label_not_present'],
    ['other agent owns the task', { issue: iss({ labels: [SYNTH, 'dispatch:claude-test', 'agent:codex'] }) }, 'owner_agent_not_unique'],
  ]
  for (const [name, o, reason] of cases) it(`refuses ${name}`, () => {
    expect(decide({ event: o.event || ev(), issue: o.issue || iss(), config: o.config || cfg() })).toEqual({ action: 'refuse', reason })
  })
  it('an unrelated label never dispatches', () => {
    expect(decide({ event: ev({ label: 'documentation' }), issue: iss({ labels: [SYNTH, 'dispatch:claude-test', 'documentation'] }), config: cfg() }).action).not.toBe('dispatch')
  })
  it('the ticket starts nothing: no agent mention, lease bound to the native event, short test lease', () => {
    const ops = plan({ decision: { action: 'dispatch', agent: 'claude', reason: 'native_trigger_test', native: true }, labels: [SYNTH, 'dispatch:claude-test'], checkpoint: { processedEventIds: [], lease: null, attempts: 0 }, event: ev(), now, issueNumber: 9, leaseMinutes: 15 })
    const comment = ops.find((o) => o.op === 'comment').body
    expect(comment).not.toMatch(/@(claude|codex)\b/)
    expect(ops.some((o) => o.op === 'addLabel' || o.op === 'removeLabel')).toBe(false)
    const cp = JSON.parse(ops.find((o) => o.op === 'checkpoint').body.slice(MARKER.length, ops.find((o) => o.op === 'checkpoint').body.indexOf(' -->')))
    expect(cp.lease).toMatchObject({ agent: 'claude', nativeEvent: 'native:1', expiresAt: '2026-11-30T15:15:00.000Z' })
    expect(cp.processedEventIds).toEqual(['native:1'])
  })
})

describe('resolveNativeEvent: webhook payload is checked against the events API', () => {
  const api = [{ id: 11, event: 'labeled', label: { name: 'dispatch:claude-test' }, actor: { login: OWNER }, created_at: '2026-11-30T14:59:00Z' }]
  it('rebinds id/time/actor to the API record', () => {
    expect(resolveNativeEvent({ event: { name: 'issues', action: 'labeled', label: 'dispatch:claude-test', actor: OWNER, id: 'x', createdAt: 'y' }, apiEvents: api })).toMatchObject({ id: 'native:11', actor: OWNER, createdAt: '2026-11-30T14:59:00Z' })
  })
  it('fails closed on forged sender, missing record or unusable metadata', () => {
    const e = { name: 'issues', action: 'labeled', label: 'dispatch:claude-test', actor: 'mallory' }
    expect(resolveNativeEvent({ event: e, apiEvents: api })).toBeNull()
    expect(resolveNativeEvent({ event: { ...e, actor: OWNER }, apiEvents: [] })).toBeNull()
    expect(resolveNativeEvent({ event: { ...e, actor: OWNER }, apiEvents: null })).toBeNull()
    expect(resolveNativeEvent({ event: { ...e, actor: OWNER }, apiEvents: [{ ...api[0], id: 'not-int' }] })).toBeNull()
  })
})

describe('verifyNativeSession: what the started cloud session checks before it reports', () => {
  const issue = { labels: [SYNTH, { name: 'dispatch:claude-test' }], user: { login: 'someone-else' } }
  const events = [{ id: 11, event: 'labeled', label: { name: 'dispatch:claude-test' }, actor: { login: OWNER }, created_at: '2026-11-30T14:59:00Z' }]
  const ticket = (o = {}) => ({ user: { login: BOT }, body: `${MARKER}${JSON.stringify({ processedEventIds: ['native:11'], attempts: 1, lease: { agent: 'claude', expiresAt: '2026-11-30T15:10:00Z', nativeEvent: 'native:11' }, ...o })} -->` })
  const base = { issue, events, comments: [ticket()], now }
  it('PASS with a valid bot-authored ticket for the exact event; issue author is irrelevant', () => {
    expect(verifyNativeSession(base)).toMatchObject({ verdict: 'PASS', eventId: 'native:11', agent: 'claude' })
  })
  const bad = [
    ['no ticket (dispatch OFF, so the kill switch holds)', { comments: [] }, 'no_dispatch_ticket'],
    ['ticket forged by a human account', { comments: [{ ...ticket(), user: { login: OWNER } }] }, 'no_dispatch_ticket'],
    ['ticket for an older event (relabel not yet dispatched)', { events: [...events, { ...events[0], id: 12 }] }, 'no_dispatch_ticket'],
    ['expired lease', { now: '2026-11-30T15:11:00Z', events: [{ ...events[0], created_at: '2026-11-30T15:00:00Z' }] }, 'lease_expired'],
    ['forged sender in the events record', { events: [{ ...events[0], actor: { login: 'mallory' } }] }, 'actor_not_allowed'],
    ['HOLD', { issue: { labels: [SYNTH, 'dispatch:claude-test', 'state:HOLD'] } }, 'hold'],
    ['ops:stop', { issue: { labels: [SYNTH, 'dispatch:claude-test', 'ops:stop'] } }, 'kill_switch'],
    ['label removed', { issue: { labels: [SYNTH] } }, 'label_not_present'],
    ['already reported (duplicate execution)', { comments: [ticket(), { user: { login: BOT }, body: `${REPORT_MARKER}native:11 -->\nreport` }] }, 'already_reported'],
    ['stale trigger', { now: '2026-11-30T16:00:00Z' }, 'stale_event'],
    ['metadata unavailable', { events: null }, 'metadata_unavailable'],
    ['corrupt checkpoint', { comments: [{ user: { login: BOT }, body: `${MARKER}{not json -->` }] }, 'corrupt_checkpoint'],
  ]
  for (const [name, o, reason] of bad) it(`REFUSE: ${name}`, () => expect(verifyNativeSession({ ...base, ...o })).toMatchObject({ verdict: 'REFUSE', reason }))
})

// in-memory GitHub: labels + comments; applies the dispatcher's own ops
function world(labels, state) {
  const w = { labels: [...labels], comments: [], nid: 1 }
  if (state) w.comments.push({ id: w.nid++, user: { login: BOT }, body: `${MARKER}${JSON.stringify(state)} -->` })
  w.client = {
    getIssue: async () => ({ labels: w.labels.map((name) => ({ name })) }),
    listComments: async () => w.comments,
    addLabel: async (_n, l) => { if (!w.labels.includes(l)) w.labels.push(l) },
    removeLabel: async (_n, l) => { w.labels = w.labels.filter((x) => x !== l) },
    comment: async (_n, b) => { w.comments.push({ id: w.nid++, user: { login: BOT }, body: b }) },
    editComment: async (id, b) => { w.comments.find((c) => c.id === id).body = b },
  }
  w.cp = () => { const c = [...w.comments].reverse().find((x) => x.body.startsWith(MARKER)); return JSON.parse(c.body.slice(MARKER.length, c.body.indexOf(' -->'))) }
  return w
}

describe('native path: report, resume, watchdog restart, bounded retries, App-applied label', () => {
  const nativeEv = (id, actor = BOT, at = '2026-11-30T14:59:30Z') => ({ id: `native:${id}`, name: 'issues', action: 'labeled', label: 'dispatch:claude-test', actor, createdAt: at })
  const go = (w, event, config = cfg()) => run({ event, issueNumber: 9, client: w.client, config })

  it('App-originated labeled event gets a ticket exactly like an Owner one', async () => {
    const w = world([SYNTH, 'dispatch:claude-test'])
    const r = await go(w, nativeEv(5, BOT))
    expect(r.decision).toMatchObject({ action: 'dispatch', native: true })
    expect(w.cp().lease).toMatchObject({ nativeEvent: 'native:5', expiresAt: '2026-11-30T15:04:00.000Z' }) // 4-minute synthetic lease
  })
  it('the session report releases the lease, resets attempts and marks a RUNNING task DONE', async () => {
    const w = world([SYNTH, 'dispatch:claude-test', 'state:RUNNING', 'agent:claude'], { processedEventIds: ['native:5'], attempts: 2, lease: { agent: 'claude', expiresAt: '2026-11-30T15:10:00Z', nativeEvent: 'native:5' } })
    const r = await go(w, { id: 'comment:1', name: 'issue_comment', action: 'created', actor: BOT, body: '<!-- d08:native-report native:5 -->\nreport', createdAt: '2026-11-30T14:59:50Z' })
    expect(r.decision).toMatchObject({ action: 'complete', setState: 'state:DONE' })
    expect(w.cp()).toMatchObject({ lease: null, attempts: 0 })
    expect(w.labels).toContain('state:DONE'); expect(w.labels).not.toContain('state:RUNNING')
  })
  it('the report marker is accepted with or without the `event=` prefix the session may write', async () => {
    for (const marker of ['<!-- d08:native-report native:5 -->', '<!-- d08:native-report event=native:5 -->']) {
      const w = world([SYNTH, 'dispatch:claude-test', 'state:RUNNING', 'agent:claude'], { processedEventIds: ['native:5'], attempts: 1, lease: { agent: 'claude', expiresAt: '2026-11-30T15:10:00Z', nativeEvent: 'native:5' } })
      expect((await go(w, { id: 'comment:11', name: 'issue_comment', action: 'created', actor: BOT, body: `${marker}\nreport`, createdAt: '2026-11-30T14:59:50Z' })).decision).toMatchObject({ action: 'complete' })
    }
    const issue = { labels: [SYNTH, 'dispatch:claude-test'] }
    const events = [{ id: 11, event: 'labeled', label: { name: 'dispatch:claude-test' }, actor: { login: OWNER }, created_at: '2026-11-30T14:59:00Z' }]
    const cp = { user: { login: BOT }, body: `${MARKER}${JSON.stringify({ processedEventIds: ['native:11'], attempts: 1, lease: { agent: 'claude', expiresAt: '2026-11-30T15:10:00Z', nativeEvent: 'native:11' } })} -->` }
    expect(verifyNativeSession({ issue, events, comments: [cp, { user: { login: BOT }, body: `${REPORT_MARKER}event=native:11 -->` }], now })).toMatchObject({ reason: 'already_reported' })
  })
  it('a report for another event, or without a lease, completes nothing', async () => {
    const w = world([SYNTH, 'dispatch:claude-test'], { processedEventIds: ['native:5'], attempts: 1, lease: { agent: 'claude', expiresAt: '2026-11-30T15:10:00Z', nativeEvent: 'native:5' } })
    const r = await go(w, { id: 'comment:2', name: 'issue_comment', action: 'created', actor: BOT, body: '<!-- d08:native-report native:99 -->', createdAt: '2026-11-30T14:59:50Z' })
    expect(r.decision).toMatchObject({ action: 'noop', reason: 'report_without_lease' })
  })
  it('a forged report from a non-allowlisted account is refused', async () => {
    const w = world([SYNTH, 'dispatch:claude-test'], { processedEventIds: ['native:5'], attempts: 1, lease: { agent: 'claude', expiresAt: '2026-11-30T15:10:00Z', nativeEvent: 'native:5' } })
    const r = await go(w, { id: 'comment:3', name: 'issue_comment', action: 'created', actor: 'mallory', body: '<!-- d08:native-report native:5 -->', createdAt: '2026-11-30T14:59:50Z' })
    expect(r.decision).toEqual({ action: 'refuse', reason: 'actor_not_allowed' })
  })
  it('auto resume: an authorized DECISION APPROVE re-applies the trigger label as the App instead of mentioning an agent', async () => {
    const w = world([SYNTH, 'dispatch:claude-test', 'state:WAITING_DECISION', 'agent:claude'], { processedEventIds: [], attempts: 1, lease: null })
    const r = await go(w, { id: 'comment:4', name: 'issue_comment', action: 'created', actor: OWNER, body: 'ok\nDECISION APPROVE', createdAt: '2026-11-30T14:59:50Z' })
    expect(r.decision).toMatchObject({ action: 'native_restart', reason: 'resume_approve' })
    expect(w.labels).toEqual(expect.arrayContaining(['dispatch:claude-test', 'state:RUNNING'])); expect(w.labels).not.toContain('state:WAITING_DECISION')
    expect(w.comments.some((c) => /@(claude|codex)\b/.test(c.body))).toBe(false)
    // the label event that restart produced is a fresh App-originated event and gets its own ticket
    const t = await go(w, nativeEv(6, BOT))
    expect(t.decision).toMatchObject({ action: 'dispatch', native: true }); expect(w.cp().attempts).toBe(2)
  })
  it('restart applies the trigger label as the very last operation, after the comment and the checkpoint', async () => {
    const w = world([SYNTH, 'dispatch:claude-test', 'state:WAITING_DECISION', 'agent:claude'], { processedEventIds: [], attempts: 0, lease: null })
    const r = await go(w, { id: 'comment:9', name: 'issue_comment', action: 'created', actor: OWNER, body: 'DECISION APPROVE', createdAt: '2026-11-30T14:59:50Z' })
    const kinds = r.ops.map((o) => o.op)
    // the trigger label leaves FIRST (no starter run for the state labels) and comes back LAST (its run is not replaced)
    expect(r.ops[0]).toEqual({ op: 'removeLabel', label: 'dispatch:claude-test' })
    expect(r.ops.at(-1)).toEqual({ op: 'addLabel', label: 'dispatch:claude-test' })
    expect(kinds.indexOf('checkpoint')).toBeLessThan(kinds.length - 1)
  })
  it('watchdog: expired native lease restarts via the label; after 3 starts without a report it escalates to HOLD with an Owner mention', async () => {
    const w = world([SYNTH, 'dispatch:claude-test', 'state:RUNNING', 'agent:claude'], { processedEventIds: [], attempts: 1, lease: { agent: 'claude', expiresAt: '2026-11-30T14:00:00Z', nativeEvent: 'native:5' } })
    const sched = (id) => ({ id: `schedule:${id}`, name: 'schedule', actor: OWNER, createdAt: now })
    expect((await go(w, sched('a'))).decision).toMatchObject({ action: 'native_restart', reason: 'lease_expired_retry' })
    const w2 = world([SYNTH, 'dispatch:claude-test', 'state:RUNNING', 'agent:claude'], { processedEventIds: [], attempts: 3, lease: { agent: 'claude', expiresAt: '2026-11-30T14:00:00Z', nativeEvent: 'native:5' } })
    expect((await go(w2, sched('b'))).decision).toMatchObject({ action: 'escalate', setState: 'state:HOLD' })
    expect(w2.comments.some((c) => c.body.startsWith('@tranhuunguyenhuy-hue D08 escalation'))).toBe(true)
    // and a manual relabel loop is bounded too
    const w3 = world([SYNTH, 'dispatch:claude-test'], { processedEventIds: [], attempts: 3, lease: null })
    expect((await go(w3, nativeEv(7))).decision).toMatchObject({ action: 'escalate', reason: 'retries_exhausted' })
  })
  it('the App-label fixture action is only built for a numeric issue and never for other labels', () => {
    expect(buildEvent({ name: 'workflow_dispatch', now, runId: '1', payload: { inputs: { action: 'native-test-label', issue: '570' } } })).toEqual({ issueNumber: 570, labelOnly: 'dispatch:claude-test' })
    expect(buildEvent({ name: 'workflow_dispatch', now, runId: '1', payload: { inputs: { action: 'native-test-label', issue: '5;rm' } } })).toBeNull()
  })
})

describe('native-verify bounded wait for the ticket', () => {
  it('waits only for a missing ticket, for at most ~2 minutes; every other refusal is immediate', () => {
    expect(shouldWait({ verdict: 'REFUSE', reason: 'no_dispatch_ticket' })).toBe(true)
    for (const reason of ['hold', 'kill_switch', 'actor_not_allowed', 'already_reported', 'lease_expired', 'metadata_unavailable', 'stale_event']) expect(shouldWait({ verdict: 'REFUSE', reason })).toBe(false)
    expect(shouldWait({ verdict: 'PASS', reason: 'ticket_valid' })).toBe(false)
    expect(WAIT.attempts * WAIT.intervalMs).toBeLessThanOrEqual(120000)
  })
})

describe('single-execution claim between duplicate sessions', () => {
  const claim = (id, nonce, login = BOT) => ({ id, user: { login }, body: `${CLAIM_MARKER}native:11 ${nonce} -->` })
  it('the lowest comment id wins; the other session loses', () => {
    const comments = [claim(100, 'aaa'), claim(101, 'bbb')]
    expect(claimStatus({ agent: 'claude', comments, eventId: 'native:11', nonce: 'aaa' })).toBe('winner')
    expect(claimStatus({ agent: 'claude', comments, eventId: 'native:11', nonce: 'bbb' })).toBe('loser')
  })
  it('own claim not visible yet is pending, never a win', () => {
    expect(claimStatus({ agent: 'claude', comments: [claim(100, 'aaa')], eventId: 'native:11', nonce: 'bbb' })).toBe('pending')
    expect(claimStatus({ agent: 'claude', comments: [], eventId: 'native:11', nonce: 'bbb' })).toBe('pending')
  })
  it('claims by a human account or for another event are ignored', () => {
    const comments = [claim(50, 'evil', OWNER), { id: 60, user: { login: BOT }, body: `${CLAIM_MARKER}native:99 zzz -->` }, claim(100, 'aaa')]
    expect(claimStatus({ agent: 'claude', comments, eventId: 'native:11', nonce: 'aaa' })).toBe('winner')
  })
})

describe('native path is agent-generic (Codex label) and never crosses agents', () => {
  const codexEv = ev({ label: 'dispatch:codex-test', id: 'native:20' })
  it('the Codex test label dispatches codex through the same dispatcher', () => {
    expect(decide({ event: codexEv, issue: iss({ labels: [SYNTH, 'dispatch:codex-test'] }), config: cfg() })).toEqual({ action: 'dispatch', agent: 'codex', reason: 'native_trigger_test', native: true })
  })
  it('both native labels on one task, or a label for the other agent, refuse', () => {
    expect(decide({ event: codexEv, issue: iss({ labels: [SYNTH, 'dispatch:codex-test', 'dispatch:claude-test'] }), config: cfg() })).toEqual({ action: 'refuse', reason: 'owner_agent_not_unique' })
    expect(decide({ event: codexEv, issue: iss({ labels: [SYNTH, 'dispatch:codex-test', 'agent:claude'] }), config: cfg() })).toEqual({ action: 'refuse', reason: 'owner_agent_not_unique' })
  })
  it('a session verifies only its own agent: Claude refuses a Codex task and Codex refuses a Claude task', () => {
    const events = [{ id: 20, event: 'labeled', label: { name: 'dispatch:codex-test' }, actor: { login: OWNER }, created_at: '2026-11-30T14:59:00Z' }]
    const cp = { user: { login: 'dongphugia-codex-agent[bot]' }, body: `${MARKER}${JSON.stringify({ processedEventIds: ['native:20'], attempts: 1, lease: { agent: 'codex', expiresAt: '2026-11-30T15:10:00Z', nativeEvent: 'native:20' } })} -->` }
    const base = { issue: { labels: [SYNTH, 'dispatch:codex-test'] }, events, comments: [cp], now }
    expect(verifyNativeSession({ ...base, agent: 'codex' })).toMatchObject({ verdict: 'PASS', agent: 'codex' })
    expect(verifyNativeSession({ ...base })).toMatchObject({ verdict: 'REFUSE', reason: 'wrong_agent' }) // default agent is claude
    expect(verifyNativeSession({ ...base, issue: { labels: [SYNTH, 'dispatch:codex-test', 'dispatch:claude-test'] }, agent: 'codex' })).toMatchObject({ reason: 'owner_agent_not_unique' })
  })
})

describe('Codex synthetic fixture boundaries', () => {
  const labels = [SYNTH, 'dispatch:codex-test', 'agent:codex', 'state:RUNNING']
  const lease = { agent: 'codex', nativeEvent: 'native:11', expiresAt: '2026-11-30T15:10:00Z' }
  const report = ev({ name: 'issue_comment', body: '<!-- d08:native-report native:11 -->' })
  it.each([OWNER, BOT, CODEX])('binds report completion to the leased App (%s)', (actor) => {
    const decision = decide({ event: { ...report, actor }, issue: iss({ labels, lease }), config: cfg() })
    expect(decision.action).toBe(actor === CODEX ? 'complete' : 'refuse')
  })
  it('refuses a native event on a real issue and on a finished fixture', () => {
    const event = ev({ label: 'dispatch:codex-test' })
    for (const [current, reason] of [[['dispatch:codex-test'], 'not_synthetic'], [[SYNTH, 'dispatch:codex-test', 'state:DONE'], 'already_done']]) {
      expect(decide({ event, issue: iss({ labels: current }), config: cfg() }).reason).toBe(reason)
    }
  })
  it('refuses a watchdog restart while the native label belongs to the previous owner', () => {
    const issue = iss({ labels: [SYNTH, 'dispatch:claude-test', 'agent:codex', 'state:RUNNING'] })
    expect(decide({ event: ev({ name: 'schedule' }), issue, config: cfg() }).action).toBe('refuse')
  })
  it('ignores a claim from the other App even if it has the lowest id', () => {
    const comments = [BOT, CODEX].map((login, i) => ({ user: { login }, id: i + 1, body: CLAIM_MARKER + 'native:11 session-' + i + ' -->' }))
    expect(claimStatus({ comments, agent: 'codex', eventId: 'native:11', nonce: 'session-1' })).toBe('winner')
  })
  it('builds the Codex App-originated label fixture', () => {
    const payload = { inputs: { action: 'native-test-label', agent: 'codex', issue: '581' } }
    expect(buildEvent({ name: 'workflow_dispatch', payload, now })).toEqual({ issueNumber: 581, labelOnly: 'dispatch:codex-test' })
  })
})

describe('#535 Hybrid real-task entry (prepared, OFF)', () => {
  const REAL_CFG = (o = {}) => cfg({ realDispatch: true, ...o })
  const realEv = (o = {}) => ev({ label: 'dispatch:claude', id: 'native:30', ...o })
  const realIss = (o = {}) => iss({ labels: ['dispatch:claude', 'agent:claude', 'state:READY'], ...o })
  it('dispatches a READY real task owned by the agent, moves it to RUNNING, and only when the committed switch is on', () => {
    expect(decide({ event: realEv(), issue: realIss(), config: REAL_CFG() })).toEqual({ action: 'dispatch', agent: 'claude', reason: 'native_trigger', native: true, setState: 'state:RUNNING' })
    expect(decide({ event: realEv(), issue: realIss(), config: cfg() })).toEqual({ action: 'refuse', reason: 'real_dispatch_off' })
    expect(decide({ event: realEv({ label: 'dispatch:codex' }), issue: realIss({ labels: ['dispatch:codex', 'agent:codex', 'state:READY'] }), config: REAL_CFG() })).toMatchObject({ action: 'dispatch', agent: 'codex' })
  })
  it.each([
    ['real label on a synthetic fixture', realIss({ labels: ['dispatch:claude', 'agent:claude', 'state:READY', 'test:synthetic'] }), 'real_label_on_synthetic'],
    ['no owner label', realIss({ labels: ['dispatch:claude', 'state:READY'] }), 'owner_agent_not_unique'],
    ['owner is the other agent', realIss({ labels: ['dispatch:claude', 'agent:codex', 'state:READY'] }), 'owner_agent_not_unique'],
    ['test and real label together', realIss({ labels: ['dispatch:claude', 'dispatch:claude-test', 'agent:claude', 'state:READY', 'test:synthetic'] }), 'owner_agent_not_unique'],
    ['HOLD', realIss({ labels: ['dispatch:claude', 'agent:claude', 'state:HOLD'] }), 'hold'],
    ['ops:stop', realIss({ labels: ['dispatch:claude', 'agent:claude', 'state:READY', 'ops:stop'] }), 'kill_switch'],
    ['waiting for a decision', realIss({ labels: ['dispatch:claude', 'agent:claude', 'state:WAITING_DECISION'] }), 'state_mismatch'],
    ['already done', realIss({ labels: ['dispatch:claude', 'agent:claude', 'state:DONE'] }), 'already_done'],
    ['live lease', realIss({ lease: { agent: 'claude', expiresAt: '2026-11-30T16:00:00Z' } }), 'lease_held'],
  ])('refuses: %s', (_n, issue, reason) => {
    expect(decide({ event: realEv(), issue, config: REAL_CFG() })).toEqual({ action: 'refuse', reason })
  })
  it('a real ticket gets the full 90-minute lease, and completion removes the trigger label before DONE', async () => {
    const w = world(['dispatch:claude', 'agent:claude', 'state:READY'])
    const run1 = await run({ event: { ...realEv(), actor: OWNER, id: 'native:31' }, issueNumber: 9, client: w.client, config: REAL_CFG() })
    expect(run1.decision).toMatchObject({ action: 'dispatch', setState: 'state:RUNNING' })
    expect(w.cp().lease).toMatchObject({ agent: 'claude', nativeEvent: 'native:31', expiresAt: '2026-11-30T16:30:00.000Z' })
    const done = await run({ event: { id: 'comment:40', name: 'issue_comment', action: 'created', actor: BOT, body: '<!-- d08:native-report native:31 -->\nok', createdAt: '2026-11-30T15:10:00Z' }, issueNumber: 9, client: w.client, config: REAL_CFG({ now: '2026-11-30T15:10:30Z' }) })
    expect(done.decision).toMatchObject({ action: 'complete', setState: 'state:DONE' })
    expect(done.ops[0]).toEqual({ op: 'removeLabel', label: 'dispatch:claude' })
    expect(w.labels).toEqual(expect.arrayContaining(['state:DONE', 'agent:claude'])); expect(w.labels).not.toContain('dispatch:claude')
  })
  it('the started session accepts a real ticket only for its own agent and never on a synthetic fixture', () => {
    const events = [{ id: 31, event: 'labeled', label: { name: 'dispatch:claude' }, actor: { login: OWNER }, created_at: '2026-11-30T14:59:00Z' }]
    const cp = { user: { login: BOT }, body: `${MARKER}${JSON.stringify({ processedEventIds: ['native:31'], attempts: 1, lease: { agent: 'claude', expiresAt: '2026-11-30T16:29:00Z', nativeEvent: 'native:31' } })} -->` }
    const base = { issue: { labels: ['dispatch:claude', 'agent:claude', 'state:RUNNING'] }, events, comments: [cp], now }
    expect(verifyNativeSession(base)).toMatchObject({ verdict: 'PASS', eventId: 'native:31' })
    expect(verifyNativeSession({ ...base, agent: 'codex' })).toMatchObject({ reason: 'wrong_agent' })
    expect(verifyNativeSession({ ...base, issue: { labels: ['dispatch:claude', 'agent:claude', 'state:RUNNING', 'test:synthetic'] } })).toMatchObject({ reason: 'real_label_on_synthetic' })
    expect(verifyNativeSession({ ...base, issue: { labels: ['dispatch:claude', 'state:RUNNING'] } })).toMatchObject({ reason: 'owner_agent_not_unique' })
    expect(verifyNativeSession({ ...base, comments: [] })).toMatchObject({ reason: 'no_dispatch_ticket' }) // switch off = no ticket = stop
  })
  it('the committed switch parses fail-closed', async () => {
    const { parseRealDispatch, realDispatchEnabled } = await import('./real-dispatch.mjs')
    expect(parseRealDispatch({ schema: 1, real_dispatch: 'enabled' })).toBe(true)
    for (const bad of [null, {}, { schema: 1, real_dispatch: 'ENABLED' }, { schema: 2, real_dispatch: 'enabled' }, { schema: 1, real_dispatch: true }]) expect(parseRealDispatch(bad)).toBe(false)
    expect(realDispatchEnabled()).toBe(true) // committed state: switch 1 of 3 on after the Owner-approved controlled activation (#535 7289141547)
  })
})

describe('#535 activation hardening', () => {
  const REAL_CFG = (o = {}) => cfg({ realDispatch: true, ...o })
  const realEv = (o = {}) => ev({ label: 'dispatch:claude', id: 'native:50', ...o })
  it('only the Owner login starts a READY real task; an App may only restart a RUNNING one', () => {
    const ready = iss({ labels: ['dispatch:claude', 'agent:claude', 'state:READY'] })
    expect(decide({ event: realEv({ actor: BOT }), issue: ready, config: REAL_CFG() })).toEqual({ action: 'refuse', reason: 'real_entry_requires_owner' })
    expect(decide({ event: realEv({ actor: OWNER }), issue: ready, config: REAL_CFG() })).toMatchObject({ action: 'dispatch', setState: 'state:RUNNING' })
    const running = iss({ labels: ['dispatch:claude', 'agent:claude', 'state:RUNNING'], attempts: 1 })
    expect(decide({ event: realEv({ actor: BOT }), issue: running, config: REAL_CFG() })).toMatchObject({ action: 'dispatch', agent: 'claude' })
  })
  it('a waiting report moves RUNNING to WAITING_DECISION (not DONE), keeps the entry label in the checkpoint, and DECISION resumes through it', async () => {
    const w = world(['dispatch:claude', 'agent:claude', 'state:RUNNING'], { processedEventIds: ['native:50'], attempts: 1, lease: { agent: 'claude', expiresAt: '2026-11-30T16:20:00Z', nativeEvent: 'native:50' } })
    const go = (event, c = REAL_CFG()) => run({ event, issueNumber: 9, client: w.client, config: c })
    const r = await go({ id: 'comment:60', name: 'issue_comment', action: 'created', actor: BOT, body: '<!-- d08:native-report native:50 waiting -->\nQuestion for the PM', createdAt: '2026-11-30T14:59:50Z' })
    expect(r.decision).toMatchObject({ action: 'complete', waiting: true, setState: 'state:WAITING_DECISION' })
    expect(w.labels).toEqual(expect.arrayContaining(['state:WAITING_DECISION', 'agent:claude'])); expect(w.labels).not.toContain('dispatch:claude'); expect(w.labels).not.toContain('state:DONE')
    expect(w.cp()).toMatchObject({ lease: null, attempts: 0, entry: 'dispatch:claude' })
    const resume = await go({ id: 'comment:61', name: 'issue_comment', action: 'created', actor: OWNER, body: 'DECISION APPROVE', createdAt: '2026-11-30T14:59:55Z' })
    expect(resume.decision).toMatchObject({ action: 'native_restart', nativeLabel: 'dispatch:claude', reason: 'resume_approve' })
    expect(resume.ops.at(-1)).toEqual({ op: 'addLabel', label: 'dispatch:claude' })
    expect(w.labels).toEqual(expect.arrayContaining(['state:RUNNING', 'dispatch:claude'])); expect(w.cp().entry).toBe(null)
  })
  it('with real dispatch on, the old mention path never starts, resumes or retries a non-synthetic task', () => {
    const plain = (labels, o = {}) => iss({ labels, ...o })
    expect(decide({ event: ev({ label: 'state:READY' }), issue: plain(['state:READY', 'agent:claude']), config: REAL_CFG() })).toEqual({ action: 'noop', reason: 'entry_label_required' })
    expect(decide({ event: ev({ name: 'issue_comment', action: 'created', body: 'DECISION APPROVE' }), issue: plain(['state:WAITING_DECISION', 'agent:claude']), config: REAL_CFG() })).toEqual({ action: 'noop', reason: 'entry_label_required' })
    expect(decide({ event: ev({ name: 'schedule' }), issue: plain(['state:RUNNING', 'agent:claude'], { lease: { agent: 'claude', expiresAt: '2026-11-30T14:00:00Z' } }), config: REAL_CFG() })).toEqual({ action: 'noop', reason: 'entry_label_required' })
    // synthetic state-machine fixtures keep the accepted behaviour
    expect(decide({ event: ev({ label: 'state:READY' }), issue: plain(['state:READY', 'agent:claude', 'test:synthetic']), config: REAL_CFG() })).toMatchObject({ action: 'dispatch' })
  })
  it('a waiting entry for the other agent is never re-applied', () => {
    const r = decide({ event: ev({ name: 'issue_comment', action: 'created', body: 'DECISION APPROVE' }), issue: iss({ labels: ['state:WAITING_DECISION', 'agent:codex'], entry: 'dispatch:claude' }), config: REAL_CFG() })
    expect(r).toEqual({ action: 'noop', reason: 'entry_label_required' })
  })
  it('lease recheck before a write: PASS only for the same event with a live lease', async () => {
    const { leaseStillCurrent } = await import('./native-verify.mjs')
    expect(leaseStillCurrent({ verdict: 'PASS', eventId: 'native:50' }, 'native:50')).toBe(true)
    expect(leaseStillCurrent({ verdict: 'PASS', eventId: 'native:51' }, 'native:50')).toBe(false)
    expect(leaseStillCurrent({ verdict: 'REFUSE', reason: 'lease_expired' }, 'native:50')).toBe(false)
    expect(leaseStillCurrent({ verdict: 'PASS', eventId: 'native:50' }, 'bogus')).toBe(false)
  })
})


describe('#597 initial-event freshness is separate from an issued real lease', () => {
  const eventId = 'native:597'
  const issue = { state: 'open', labels: ['dispatch:claude', 'agent:claude', 'state:RUNNING'] }
  const events = [{ id: 597, event: 'labeled', label: { name: 'dispatch:claude' }, actor: { login: OWNER }, created_at: '2026-12-01T08:09:38Z' }]
  const checkpoint = (lease = { agent: 'claude', nativeEvent: eventId, expiresAt: '2026-12-01T09:40:16.302Z' }) => ({ user: { login: BOT }, body: `${MARKER}${JSON.stringify({ processedEventIds: [eventId], attempts: 1, lease })} -->` })
  const base = { issue, events, comments: [checkpoint()], now: '2026-12-01T09:00:00Z' }
  it('still refuses a stale initial start but permits a same-event live lease recheck after 30 minutes', () => {
    expect(verifyNativeSession(base)).toMatchObject({ verdict: 'REFUSE', reason: 'stale_event' })
    expect(verifyNativeSession({ ...base, leaseEvent: eventId })).toMatchObject({ verdict: 'PASS', eventId })
  })
  it('refuses at expiry and afterwards even with an exact lease event', () => {
    for (const now of ['2026-12-01T09:40:16.302Z', '2026-12-01T09:41:00Z']) {
      expect(verifyNativeSession({ ...base, now, leaseEvent: eventId })).toMatchObject({ verdict: 'REFUSE', reason: 'lease_expired' })
    }
  })
  it.each([
    ['wrong event', { leaseEvent: 'native:598' }, 'event_changed'],
    ['invalid event', { leaseEvent: 'bogus' }, 'event_changed'],
    ['new trigger', { events: [...events, { ...events[0], id: 598 }] }, 'event_changed'],
    ['future trigger', { now: '2026-12-01T08:00:00Z' }, 'stale_event'],
    ['missing ticket', { comments: [] }, 'no_dispatch_ticket'],
    ['wrong ticket agent', { comments: [checkpoint({ agent: 'codex', nativeEvent: eventId, expiresAt: '2026-12-01T09:40:16.302Z' })] }, 'ticket_agent_mismatch'],
    ['HOLD', { issue: { ...issue, labels: [...issue.labels, 'state:HOLD'] } }, 'hold'],
    ['stop', { issue: { ...issue, labels: [...issue.labels, 'ops:stop'] } }, 'kill_switch'],
    ['ambiguous state', { issue: { ...issue, labels: [...issue.labels, 'state:READY'] } }, 'state_mismatch'],
    ['closed', { issue: { ...issue, state: 'closed' } }, 'already_done'],
    ['already reported', { comments: [checkpoint(), { user: { login: BOT }, body: `${REPORT_MARKER}${eventId} -->` }] }, 'already_reported'],
  ])('refuses %s during lease recheck', (_name, overrides, reason) => {
    expect(verifyNativeSession({ ...base, leaseEvent: eventId, ...overrides })).toMatchObject({ verdict: 'REFUSE', reason })
  })
})


describe('#597 session-bound lease proof', () => {
  const eventId = 'native:597'
  const proof = 'a'.repeat(64)
  const other = 'b'.repeat(64)
  const claim = (id, nonce, login = BOT, event = eventId) => ({ id, user: { login }, body: `${CLAIM_MARKER}${event} ${nonce} -->` })
  const ticket = { user: { login: BOT }, body: `${MARKER}${JSON.stringify({ processedEventIds: [eventId], attempts: 1, lease: { agent: 'claude', nativeEvent: eventId, expiresAt: '2026-12-01T09:40:16.302Z' } })} -->` }
  const base = {
    issue: { state: 'open', labels: ['dispatch:claude', 'agent:claude', 'state:RUNNING'] },
    events: [{ id: 597, event: 'labeled', label: { name: 'dispatch:claude' }, actor: { login: OWNER }, created_at: '2026-12-01T08:09:38Z' }],
    now: '2026-12-01T09:00:00Z', leaseEvent: eventId,
    comments: [ticket, claim(100, claimCommitment(proof)), claim(101, claimCommitment(other))],
  }
  it('accepts only the winning session with its own private proof, after 30 minutes within lease', () => {
    expect(verifyClaimedLease(base, proof)).toMatchObject({ verdict: 'PASS', eventId })
    expect(verifyClaimedLease(base, other)).toMatchObject({ verdict: 'REFUSE', reason: 'duplicate_session_lost_claim' })
    expect(verifyClaimedLease(base, claimCommitment(proof))).toMatchObject({ verdict: 'REFUSE', reason: 'session_claim_unverified' })
  })
  it.each([undefined, null, '', 'bad', 'A'.repeat(64)])('refuses missing or invalid local proof (%s)', p => {
    expect(verifyClaimedLease(base, p)).toMatchObject({ verdict: 'REFUSE', reason: 'session_proof_missing' })
  })
  it.each([
    ['no claim', { comments: [ticket] }, 'session_claim_unverified'],
    ['forged human claim', { comments: [ticket, claim(1, claimCommitment(proof), OWNER)] }, 'session_claim_unverified'],
    ['other agent claim', { comments: [ticket, claim(1, claimCommitment(proof), CODEX)] }, 'session_claim_unverified'],
    ['replayed claim from other event', { comments: [ticket, claim(1, claimCommitment(proof), BOT, 'native:598')] }, 'session_claim_unverified'],
    ['expired', { now: '2026-12-01T09:40:16.302Z' }, 'lease_expired'],
    ['wrong event', { leaseEvent: 'native:598' }, 'event_changed'],
    ['no event', { leaseEvent: null }, 'event_changed'],
    ['HOLD', { issue: { ...base.issue, labels: [...base.issue.labels, 'state:HOLD'] } }, 'hold'],
    ['stop', { issue: { ...base.issue, labels: [...base.issue.labels, 'ops:stop'] } }, 'kill_switch'],
    ['already reported', { comments: [...base.comments, { user: { login: BOT }, body: `${REPORT_MARKER}${eventId} -->` }] }, 'already_reported'],
  ])('refuses %s', (_name, overrides, reason) => {
    expect(verifyClaimedLease({ ...base, ...overrides }, proof)).toMatchObject({ verdict: 'REFUSE', reason })
  })
})
