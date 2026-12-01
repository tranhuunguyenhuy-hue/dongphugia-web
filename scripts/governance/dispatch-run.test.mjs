import { describe, it, expect } from 'vitest'
import { buildEvent, ALLOWED_ACTORS } from './dispatch-run.mjs'

const now = '2026-11-30T10:30:00Z'
describe('D08 event mapping', () => {
  it('labeled issue event', () => {
    const b = buildEvent({ name: 'issues', now, payload: { action: 'labeled', label: { name: 'state:READY' }, sender: { login: 'tranhuunguyenhuy-hue' }, issue: { number: 9, updated_at: '2026-11-30T10:29:00Z' } } })
    expect(b).toEqual({ issueNumber: 9, event: { id: 'issues:9:state:READY:2026-11-30T10:29:00Z', name: 'issues', action: 'labeled', label: 'state:READY', actor: 'tranhuunguyenhuy-hue', createdAt: '2026-11-30T10:29:00Z' } })
  })
  it('issue comment event; PR comments are ignored', () => {
    const p = { action: 'created', sender: { login: 'x' }, issue: { number: 9 }, comment: { id: 5, body: 'DECISION APPROVE', created_at: '2026-11-30T10:29:30Z' } }
    expect(buildEvent({ name: 'issue_comment', now, payload: p }).event).toMatchObject({ id: 'comment:5', actor: 'x', body: 'DECISION APPROVE' })
    expect(buildEvent({ name: 'issue_comment', now, payload: { ...p, issue: { number: 9, pull_request: {} } } })).toBeNull()
  })
  it('edited comments and unrelated events are not acted on', () => {
    expect(buildEvent({ name: 'issue_comment', now, payload: { action: 'edited', issue: { number: 1 }, comment: { id: 1 } } })).toBeNull()
    expect(buildEvent({ name: 'push', now, payload: {} })).toBeNull()
  })
  it('schedule events have an hour-scoped id so each run is distinct but a re-delivery is not', () => {
    const b = buildEvent({ name: 'schedule', now, runId: '77', payload: {} })
    expect(b.issueNumber).toBeNull()
    expect(b.event.id).toBe('schedule:2026-11-30T10:77')
  })
  it('actors are the Owner and the two agent Apps only', () => {
    expect(ALLOWED_ACTORS).toEqual(['tranhuunguyenhuy-hue', 'dongphugia-claude-agent[bot]', 'dongphugia-codex-agent[bot]'])
  })

  it('a manual watchdog run targets one numeric issue only', () => {
    const b = buildEvent({ name: 'workflow_dispatch', now, runId: '5', payload: { sender: { login: 'tranhuunguyenhuy-hue' }, inputs: { issue: '552' } } })
    expect(b).toEqual({ issueNumber: 552, event: { id: 'manual:5', name: 'schedule', manual: true, actor: 'tranhuunguyenhuy-hue', createdAt: now } })
    expect(buildEvent({ name: 'workflow_dispatch', now, runId: '5', payload: { inputs: { issue: '1; rm -rf' } } })).toBeNull()
    expect(buildEvent({ name: 'workflow_dispatch', now, runId: '5', payload: { inputs: {} } })).toBeNull()
  })
})
