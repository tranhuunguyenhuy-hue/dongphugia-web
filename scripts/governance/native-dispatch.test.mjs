import { describe, it, expect } from 'vitest'
import { decide, resolveNativeEvent } from './dispatch.mjs'
import { plan, MARKER } from './apply-decision.mjs'
import { verifyNativeSession, REPORT_MARKER } from './native-verify.mjs'

const now = '2026-11-30T15:00:00Z'
const OWNER = 'tranhuunguyenhuy-hue'
const BOT = 'dongphugia-claude-agent[bot]'
const cfg = (o = {}) => ({ allowedActors: [OWNER, BOT], killSwitch: false, now, ...o })
const ev = (o = {}) => ({ id: 'native:1', name: 'issues', action: 'labeled', label: 'dispatch:claude-test', actor: OWNER, createdAt: '2026-11-30T14:59:00Z', ...o })
const iss = (o = {}) => ({ labels: ['dispatch:claude-test'], processedEventIds: [], lease: null, attempts: 0, ...o })

describe('native trigger start (TEST) goes through the single dispatcher', () => {
  it('App-originated and Owner-originated events dispatch claude without changing any state label', () => {
    for (const actor of [OWNER, BOT]) expect(decide({ event: ev({ actor }), issue: iss(), config: cfg() })).toEqual({ action: 'dispatch', agent: 'claude', reason: 'native_trigger_test', native: true })
  })
  const cases = [
    ['forged / unlisted sender', { event: ev({ actor: 'mallory' }) }, 'actor_not_allowed'],
    ['replayed event id', { issue: iss({ processedEventIds: ['native:1'] }) }, 'duplicate_event'],
    ['stale event', { event: ev({ createdAt: '2026-11-30T13:00:00Z' }) }, 'stale_event'],
    ['HOLD', { issue: iss({ labels: ['dispatch:claude-test', 'state:HOLD'] }) }, 'hold'],
    ['ops:stop', { issue: iss({ labels: ['dispatch:claude-test', 'ops:stop'] }) }, 'kill_switch'],
    ['kill switch variable', { config: cfg({ killSwitch: true }) }, 'kill_switch'],
    ['live lease (relabel while running)', { issue: iss({ lease: { agent: 'claude', expiresAt: '2026-11-30T15:10:00Z' } }) }, 'lease_held'],
    ['label removed before processing', { issue: iss({ labels: [] }) }, 'label_not_present'],
    ['other agent owns the task', { issue: iss({ labels: ['dispatch:claude-test', 'agent:codex'] }) }, 'owner_agent_not_unique'],
  ]
  for (const [name, o, reason] of cases) it(`refuses ${name}`, () => {
    expect(decide({ event: o.event || ev(), issue: o.issue || iss(), config: o.config || cfg() })).toEqual({ action: 'refuse', reason })
  })
  it('an unrelated label never dispatches', () => {
    expect(decide({ event: ev({ label: 'documentation' }), issue: iss({ labels: ['dispatch:claude-test', 'documentation'] }), config: cfg() }).action).not.toBe('dispatch')
  })
  it('the ticket starts nothing: no agent mention, lease bound to the native event, short test lease', () => {
    const ops = plan({ decision: { action: 'dispatch', agent: 'claude', reason: 'native_trigger_test', native: true }, labels: ['dispatch:claude-test'], checkpoint: { processedEventIds: [], lease: null, attempts: 0 }, event: ev(), now, issueNumber: 9, leaseMinutes: 15 })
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
  const issue = { labels: [{ name: 'dispatch:claude-test' }], user: { login: 'someone-else' } }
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
    ['HOLD', { issue: { labels: ['dispatch:claude-test', 'state:HOLD'] } }, 'hold'],
    ['ops:stop', { issue: { labels: ['dispatch:claude-test', 'ops:stop'] } }, 'kill_switch'],
    ['label removed', { issue: { labels: [] } }, 'label_not_present'],
    ['already reported (duplicate execution)', { comments: [ticket(), { user: { login: OWNER }, body: `${REPORT_MARKER}native:11 -->\nreport` }] }, 'already_reported'],
    ['stale trigger', { now: '2026-11-30T16:00:00Z' }, 'stale_event'],
    ['metadata unavailable', { events: null }, 'metadata_unavailable'],
    ['corrupt checkpoint', { comments: [{ user: { login: BOT }, body: `${MARKER}{not json -->` }] }, 'corrupt_checkpoint'],
  ]
  for (const [name, o, reason] of bad) it(`REFUSE: ${name}`, () => expect(verifyNativeSession({ ...base, ...o })).toMatchObject({ verdict: 'REFUSE', reason }))
})
