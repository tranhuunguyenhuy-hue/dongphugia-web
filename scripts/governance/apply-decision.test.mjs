import { describe, it, expect } from 'vitest';
import { run, readCheckpoint, MARKER } from './apply-decision.mjs';

const now = '2026-11-30T08:00:00Z';
const cfg = { allowedActors: ['tranhuunguyenhuy-hue'], killSwitch: false, now };
function fake({ labels, comments = [] }) {
  const log = [];
  let nextId = 100;
  return {
    log,
    client: {
      getIssue: async () => ({ labels: labels.map((name) => ({ name })) }),
      listComments: async () => comments,
      addLabel: async (n, l) => log.push(['add', l]),
      removeLabel: async (n, l) => log.push(['rm', l]),
      comment: async (n, b) => log.push(['comment', b, nextId++]),
      editComment: async (id, b) => log.push(['edit', id, b]),
    },
  };
}
const ev = (o = {}) => ({ id: 'd1', name: 'issues', action: 'labeled', label: 'state:READY', actor: 'tranhuunguyenhuy-hue', createdAt: '2026-11-30T07:59:00Z', ...o });
const cpComment = (state, login = 'dongphugia-claude-agent[bot]') => ({ id: 7, user: { login }, body: `${MARKER}${JSON.stringify(state)} -->` });

describe('D08 apply-decision', () => {
  it('READY: one dispatch mention, RUNNING label, lease checkpoint', async () => {
    const f = fake({ labels: ['state:READY', 'agent:codex'] });
    const r = await run({ event: ev(), issueNumber: 9, client: f.client, config: cfg });
    expect(r.decision.action).toBe('dispatch');
    expect(f.log.filter((x) => x[0] === 'comment' && x[1].startsWith('@codex'))).toHaveLength(1);
    expect(f.log).toContainEqual(['rm', 'state:READY']);
    expect(f.log).toContainEqual(['add', 'state:RUNNING']);
    const cp = f.log.find((x) => x[0] === 'comment' && x[1].startsWith(MARKER));
    expect(JSON.parse(cp[1].slice(MARKER.length, cp[1].indexOf(' -->')))).toMatchObject({ processedEventIds: ['d1'], attempts: 1, lease: { agent: 'codex' } });
  });
  it('replay of the same event after checkpoint is refused, nothing written', async () => {
    const f = fake({ labels: ['state:READY', 'agent:codex'], comments: [cpComment({ processedEventIds: ['d1'], lease: null, attempts: 0 })] });
    const r = await run({ event: ev(), issueNumber: 9, client: f.client, config: cfg });
    expect(r.decision).toEqual({ action: 'refuse', reason: 'duplicate_event' });
    expect(f.log).toEqual([]);
  });
  it('forged checkpoint by a human is ignored (lease cannot be faked)', async () => {
    const forged = cpComment({ processedEventIds: [], lease: { agent: 'codex', expiresAt: '2099-01-01T00:00:00Z' }, attempts: 0 }, 'someone');
    expect(readCheckpoint([forged]).id).toBeNull();
  });
  it('corrupt bot checkpoint fails closed', async () => {
    const f = fake({ labels: ['state:READY', 'agent:codex'], comments: [{ id: 7, user: { login: 'dongphugia-codex-agent[bot]' }, body: `${MARKER}{oops -->` }] });
    const r = await run({ event: ev(), issueNumber: 9, client: f.client, config: cfg });
    expect(r.decision.reason).toBe('corrupt_checkpoint');
    expect(f.log).toEqual([]);
  });
  it('takeover: claude lease expired, owner label switched to codex, watchdog re-dispatches codex', async () => {
    const f = fake({ labels: ['state:RUNNING', 'agent:codex'], comments: [cpComment({ processedEventIds: [], lease: { agent: 'claude', expiresAt: '2026-11-30T06:00:00Z' }, attempts: 1 })] });
    const r = await run({ event: ev({ id: 'w1', name: 'schedule' }), issueNumber: 9, client: f.client, config: cfg });
    expect(r.decision).toMatchObject({ action: 'dispatch', agent: 'codex' });
    expect(f.log.some((x) => x[0] === 'edit' && x[2].includes('"attempts":2'))).toBe(true);
  });
  it('retries exhausted: escalate to Owner, HOLD, lease cleared, no dispatch mention', async () => {
    const f = fake({ labels: ['state:RUNNING', 'agent:claude'], comments: [cpComment({ processedEventIds: [], lease: { agent: 'claude', expiresAt: '2026-11-30T06:00:00Z' }, attempts: 3 })] });
    const r = await run({ event: ev({ id: 'w2', name: 'schedule' }), issueNumber: 9, client: f.client, config: cfg });
    expect(r.decision.action).toBe('escalate');
    expect(f.log).toContainEqual(['add', 'state:HOLD']);
    expect(f.log.some((x) => x[0] === 'comment' && /^@(claude|codex)/.test(x[1]))).toBe(false);
  });

  it('synthetic test issues get a 2 minute lease; every other issue keeps the full lease', async () => {
    const lease = async (labels) => {
      const f = fake({ labels })
      await run({ event: ev(), issueNumber: 9, client: f.client, config: cfg })
      const cp = f.log.find((x) => x[0] === 'comment' && x[1].startsWith(MARKER))
      return Date.parse(JSON.parse(cp[1].slice(MARKER.length, cp[1].indexOf(' -->'))).lease.expiresAt) - Date.parse(now)
    }
    expect(await lease(['state:READY', 'agent:codex', 'test:synthetic'])).toBe(2 * 60000)
    expect(await lease(['state:READY', 'agent:codex'])).toBe(90 * 60000)
  })
  it('a manual watchdog run is refused for any issue that is not synthetic', async () => {
    const f = fake({ labels: ['state:RUNNING', 'agent:claude'] })
    const r = await run({ event: ev({ id: 'm1', name: 'schedule', manual: true }), issueNumber: 9, client: f.client, config: cfg })
    expect(r.decision).toEqual({ action: 'refuse', reason: 'manual_run_only_for_synthetic_issues' })
    expect(f.log).toEqual([])
  })
});
