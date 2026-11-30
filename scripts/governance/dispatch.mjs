// D08 deterministic dispatcher decision (#535). Pure function, no network, no model call.
// Input: a GitHub event + current issue state. Output: one decision. Fails closed on anything unexpected.
export const STATES = ['state:READY', 'state:RUNNING', 'state:WAITING_DECISION', 'state:HOLD', 'state:DONE'];
export const AGENTS = { 'agent:claude': 'claude', 'agent:codex': 'codex' };
export const LIMITS = { maxAttempts: 3, leaseMinutes: 90 };

const has = (labels, l) => labels.includes(l);
const stateOf = (labels) => {
  const s = labels.filter((l) => STATES.includes(l));
  return s.length === 1 ? s[0] : null;
};

/**
 * @param {object} p
 * @param {{id:string, name:string, action?:string, actor:string, label?:string, body?:string, createdAt:string}} p.event
 * @param {{labels:string[], processedEventIds:string[], lease?:{agent:string, expiresAt:string}|null, attempts:number}} p.issue
 * @param {{allowedActors:string[], killSwitch:boolean, now:string}} p.config
 */
export function decide({ event, issue, config }) {
  const refuse = (reason) => ({ action: 'refuse', reason });
  if (!event || !issue || !config) return refuse('missing_input');
  if (config.killSwitch || has(issue.labels, 'ops:stop')) return refuse('kill_switch');
  if (!config.allowedActors.includes(event.actor)) return refuse('actor_not_allowed');
  if (issue.processedEventIds.includes(event.id)) return refuse('duplicate_event');
  const ageMin = (Date.parse(config.now) - Date.parse(event.createdAt)) / 60000;
  if (!Number.isFinite(ageMin) || ageMin < 0 || ageMin > 30) return refuse('stale_event');
  const state = stateOf(issue.labels);
  if (!state) return refuse('ambiguous_state');
  if (state === 'state:HOLD') return refuse('hold');
  const agents = issue.labels.filter((l) => l in AGENTS);
  if (agents.length !== 1) return refuse('owner_agent_not_unique');
  const agent = AGENTS[agents[0]];
  const leaseLive = issue.lease && Date.parse(issue.lease.expiresAt) > Date.parse(config.now);

  // Recovery (watchdog schedule): expire stale leases, bounded retries.
  if (event.name === 'schedule') {
    if (state !== 'state:RUNNING') return { action: 'noop', reason: 'not_running' };
    if (leaseLive) return { action: 'noop', reason: 'lease_live' };
    if (issue.attempts >= LIMITS.maxAttempts) return { action: 'escalate', to: 'owner', reason: 'retries_exhausted', setState: 'state:HOLD' };
    return { action: 'dispatch', agent, reason: 'lease_expired_retry', setState: 'state:RUNNING' };
  }
  // Auto Dispatch: READY label added.
  if (event.name === 'issues' && event.action === 'labeled' && event.label === 'state:READY') {
    if (state !== 'state:READY') return refuse('state_mismatch');
    if (leaseLive) return refuse('lease_held');
    return { action: 'dispatch', agent, reason: 'ready', setState: 'state:RUNNING' };
  }
  // Resume: explicit decision line from an allowed actor while waiting. Arbitrary text is never executed.
  if (event.name === 'issue_comment') {
    if (state !== 'state:WAITING_DECISION') return { action: 'noop', reason: 'not_waiting' };
    const m = /^DECISION (APPROVE|REJECT|HOLD)\s*$/m.exec(event.body || '');
    if (!m) return { action: 'noop', reason: 'no_decision_line' };
    if (m[1] === 'HOLD') return { action: 'label', setState: 'state:HOLD', reason: 'decision_hold' };
    return { action: 'dispatch', agent, reason: `resume_${m[1].toLowerCase()}`, setState: 'state:RUNNING' };
  }
  // Handoff: owner-agent label switched while not running.
  if (event.name === 'issues' && event.action === 'labeled' && event.label in AGENTS) {
    if (leaseLive) return refuse('lease_held');
    return { action: 'noop', reason: 'handoff_recorded' };
  }
  return { action: 'noop', reason: 'unhandled_event' };
}
