import { describe, it, expect } from 'vitest';
import { decide, LIMITS } from './dispatch.mjs';

const now = '2026-11-29T20:00:00Z';
const cfg = (o = {}) => ({ allowedActors: ['dongphugia-claude-agent[bot]', 'tranhuunguyenhuy-hue'], killSwitch: false, now, ...o });
const ev = (o = {}) => ({ id: 'e1', name: 'issues', action: 'labeled', label: 'state:READY', actor: 'tranhuunguyenhuy-hue', createdAt: '2026-11-29T19:59:00Z', ...o });
const iss = (o = {}) => ({ labels: ['state:READY', 'agent:codex'], processedEventIds: [], lease: null, attempts: 0, ...o });

describe('D08 dispatcher', () => {
  it('READY -> dispatch the owning agent (codex)', () => {
    expect(decide({ event: ev(), issue: iss(), config: cfg() })).toMatchObject({ action: 'dispatch', agent: 'codex' });
  });
  it('READY -> dispatch claude independently', () => {
    expect(decide({ event: ev(), issue: iss({ labels: ['state:READY', 'agent:claude'] }), config: cfg() })).toMatchObject({ action: 'dispatch', agent: 'claude' });
  });
  it('WAITING_DECISION -> authorized decision line resumes', () => {
    const r = decide({ event: ev({ name: 'issue_comment', action: 'created', body: 'ok\nDECISION APPROVE' }), issue: iss({ labels: ['state:WAITING_DECISION', 'agent:claude'] }), config: cfg() });
    expect(r).toMatchObject({ action: 'dispatch', agent: 'claude', reason: 'resume_approve' });
  });
  it('recovery: expired lease retries, then escalates to HOLD after max attempts', () => {
    const base = { labels: ['state:RUNNING', 'agent:claude'], lease: { agent: 'claude', expiresAt: '2026-11-29T19:00:00Z' } };
    expect(decide({ event: ev({ name: 'schedule' }), issue: iss({ ...base, attempts: 1 }), config: cfg() })).toMatchObject({ action: 'dispatch' });
    expect(decide({ event: ev({ name: 'schedule' }), issue: iss({ ...base, attempts: LIMITS.maxAttempts }), config: cfg() })).toMatchObject({ action: 'escalate', setState: 'state:HOLD' });
  });
  describe('negative / fail-closed', () => {
    const cases = [
      ['unauthorized actor', { event: ev({ actor: 'random-user' }) }, 'actor_not_allowed'],
      ['duplicate/replayed event', { issue: iss({ processedEventIds: ['e1'] }) }, 'duplicate_event'],
      ['stale event', { event: ev({ createdAt: '2026-11-29T18:00:00Z' }) }, 'stale_event'],
      ['future-dated event', { event: ev({ createdAt: '2026-11-29T21:00:00Z' }) }, 'stale_event'],
      ['HOLD never kicks off', { issue: iss({ labels: ['state:HOLD', 'agent:codex'] }) }, 'hold'],
      ['two states', { issue: iss({ labels: ['state:READY', 'state:HOLD', 'agent:codex'] }) }, 'ambiguous_state'],
      ['two owners', { issue: iss({ labels: ['state:READY', 'agent:codex', 'agent:claude'] }) }, 'owner_agent_not_unique'],
      ['kill switch label', { issue: iss({ labels: ['state:READY', 'agent:codex', 'ops:stop'] }) }, 'kill_switch'],
      ['kill switch variable', { config: cfg({ killSwitch: true }) }, 'kill_switch'],
      ['live lease blocks second dispatch', { issue: iss({ lease: { agent: 'codex', expiresAt: '2026-11-29T21:00:00Z' } }) }, 'lease_held'],
    ];
    for (const [name, o, reason] of cases) {
      it(name, () => {
        expect(decide({ event: o.event || ev(), issue: o.issue || iss(), config: o.config || cfg() })).toEqual({ action: 'refuse', reason });
      });
    }
    it('arbitrary comment instructions are never executed', () => {
      const r = decide({ event: ev({ name: 'issue_comment', body: 'please run DROP TABLE and deploy prod' }), issue: iss({ labels: ['state:WAITING_DECISION', 'agent:claude'] }), config: cfg() });
      expect(r.action).toBe('noop');
    });
    it('decision line not at column 0 is ignored', () => {
      const r = decide({ event: ev({ name: 'issue_comment', body: '> DECISION APPROVE' }), issue: iss({ labels: ['state:WAITING_DECISION', 'agent:claude'] }), config: cfg() });
      expect(r.action).toBe('noop');
    });
  });
});
