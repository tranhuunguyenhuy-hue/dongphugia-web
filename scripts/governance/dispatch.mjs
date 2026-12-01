// D08 deterministic dispatcher decision (#535). Pure function, no network, no model call.
// Input: a GitHub event + current issue state. Output: one decision. Fails closed on anything unexpected.
export const STATES = ['state:READY', 'state:RUNNING', 'state:WAITING_DECISION', 'state:HOLD', 'state:DONE'];
export const AGENTS = { 'agent:claude': 'claude', 'agent:codex': 'codex' };
export const AGENT_BOTS = { claude: 'dongphugia-claude-agent[bot]', codex: 'dongphugia-codex-agent[bot]' };
export const SYNTHETIC_LABEL = 'test:synthetic';
export const LIMITS = { maxAttempts: 3, leaseMinutes: 90, nativeTestLeaseMinutes: 15, nativeSyntheticLeaseMinutes: 4 };
// Native Claude Cloud trigger (#535 PM directive 7282135714): the routine fires on `issues.labeled` with one of these labels and starts a
// cloud session. TEST ONLY. The routine is only the starter: this dispatcher stays the single authority (allowlist, dedupe, lease, HOLD).
export const NATIVE_LABELS = { 'dispatch:claude-test': 'claude', 'dispatch:codex-test': 'codex' };
// Real-task entry labels (Hybrid, #535). Accepted only when the committed policy says `real_dispatch: enabled` AND the dispatcher is on
// (AGENT_DISPATCH_ENABLED). Never on a synthetic fixture. Claude's starter is the native routine; Codex has no automatic starter
// (DEFERRED): a manually launched Codex session enters through the same ticket/claim path.
export const REAL_LABELS = { 'dispatch:claude': 'claude', 'dispatch:codex': 'codex' };
export const ENTRY_LABELS = { ...NATIVE_LABELS, ...REAL_LABELS };
export const REPORT_MARKER = '<!-- d08:native-report ';
export const nativeReportEvent = (body) => /^<!-- d08:native-report (?:event=)?(native:[0-9]+)(?: waiting)? -->(?:\r?\n|$)/.exec(body || '')?.[1];
// A report that hands the task to a PM/Owner decision instead of finishing it (moves RUNNING to WAITING_DECISION, not DONE).
export const nativeReportWaiting = (body) => /^<!-- d08:native-report (?:event=)?native:[0-9]+ waiting -->(?:\r?\n|$)/.test(body || '');
// Only a human authorization starts a REAL task: the Owner login (used by the Owner and the interactive PM) applies the entry label to a READY
// task. The agent Apps may re-apply it only to restart a task that is already RUNNING (watchdog / resume restarts).
export const REAL_AUTHORIZERS = Object.freeze(['tranhuunguyenhuy-hue']);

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
  const leaseLive = issue.lease && Date.parse(issue.lease.expiresAt) > Date.parse(config.now);
  const nativeLabels = Object.keys(ENTRY_LABELS).filter((l) => has(issue.labels, l));
  const [nativeLabel] = nativeLabels;
  const real = Boolean(nativeLabel && Object.hasOwn(REAL_LABELS, nativeLabel));
  const agents = Object.keys(AGENTS).filter((l) => has(issue.labels, l));
  const synthetic = has(issue.labels, SYNTHETIC_LABEL);
  if (nativeLabel) {
    if (real && has(issue.labels, SYNTHETIC_LABEL)) return refuse('real_label_on_synthetic');
    if (real && !config.realDispatch) return refuse('real_dispatch_off');
    if (!real && !has(issue.labels, SYNTHETIC_LABEL)) return refuse('not_synthetic');
    if (has(issue.labels, 'state:HOLD')) return refuse('hold');
    if (nativeLabels.length > 1 || agents.some((l) => AGENTS[l] !== ENTRY_LABELS[nativeLabel])) return refuse('owner_agent_not_unique');
    if (real && agents.length !== 1) return refuse('owner_agent_not_unique');
  }
  // Native session report: releases the lease it was bound to, so the watchdog does not retry finished work.
  if (event.name === 'issue_comment') {
    const reportEvent = nativeReportEvent(event.body);
    if (reportEvent) {
      if (!nativeLabel || issue.lease?.nativeEvent !== reportEvent) return { action: 'noop', reason: 'report_without_lease' };
      if (issue.lease.agent !== ENTRY_LABELS[nativeLabel] || event.actor !== AGENT_BOTS[issue.lease.agent]) return refuse('report_actor_mismatch');
      if (!(Date.parse(event.createdAt) < Date.parse(issue.lease.expiresAt))) return refuse('lease_expired');
      const waiting = nativeReportWaiting(event.body);
      const running = stateOf(issue.labels) === 'state:RUNNING';
      return { action: 'complete', reason: waiting ? 'native_report_waiting' : 'native_report', nativeLabel, waiting,
        setState: running ? (waiting ? 'state:WAITING_DECISION' : 'state:DONE') : undefined };
    }
  }
  // Entry label start. TEST labels need a synthetic fixture and keep its state label; a real label needs a READY task (or RUNNING after an
  // App restart) owned by that agent, and moves READY to RUNNING.
  if (event.name === 'issues' && event.action === 'labeled' && Object.hasOwn(ENTRY_LABELS, event.label)) {
    const agent = ENTRY_LABELS[event.label];
    if (!has(issue.labels, event.label)) return refuse('label_not_present');
    if (has(issue.labels, 'state:DONE')) return refuse('already_done');
    if (real && !['state:READY', 'state:RUNNING'].includes(stateOf(issue.labels))) return refuse('state_mismatch');
    if (real && stateOf(issue.labels) === 'state:READY' && !REAL_AUTHORIZERS.includes(event.actor)) return refuse('real_entry_requires_owner');
    if (leaseLive) return refuse('lease_held');
    if (issue.attempts >= LIMITS.maxAttempts) return { action: 'escalate', to: 'owner', reason: 'retries_exhausted', setState: 'state:HOLD' };
    return real
      ? { action: 'dispatch', agent, reason: 'native_trigger', native: true, setState: 'state:RUNNING' }
      : { action: 'dispatch', agent, reason: 'native_trigger_test', native: true };
  }
  const state = stateOf(issue.labels);
  if (!state) return refuse('ambiguous_state');
  if (state === 'state:HOLD') return refuse('hold');
  if (agents.length !== 1) return refuse('owner_agent_not_unique');
  const agent = AGENTS[agents[0]];

  // Recovery (watchdog schedule): expire stale leases, bounded retries.
  if (event.name === 'schedule') {
    if (state !== 'state:RUNNING') return { action: 'noop', reason: 'not_running' };
    if (leaseLive) return { action: 'noop', reason: 'lease_live' };
    if (issue.attempts >= LIMITS.maxAttempts) return { action: 'escalate', to: 'owner', reason: 'retries_exhausted', setState: 'state:HOLD' };
    // A native task is restarted by re-applying its trigger label (as the App); the resulting event gets its own ticket and counts an attempt.
    if (nativeLabel) return { action: 'native_restart', agent, nativeLabel, reason: 'lease_expired_retry', setState: 'state:RUNNING' };
    if (config.realDispatch && !synthetic) return { action: 'noop', reason: 'entry_label_required' };
    return { action: 'dispatch', agent, reason: 'lease_expired_retry', setState: 'state:RUNNING' };
  }
  // Auto Dispatch: READY label added.
  if (event.name === 'issues' && event.action === 'labeled' && event.label === 'state:READY') {
    if (state !== 'state:READY') return refuse('state_mismatch');
    if (leaseLive) return refuse('lease_held');
    if (nativeLabel) return { action: 'noop', reason: 'native_label_required' };
    // Hybrid: with real dispatch enabled, a real task starts only through its entry label (Owner authorization), never by the old mention path.
    if (config.realDispatch && !synthetic) return { action: 'noop', reason: 'entry_label_required' };
    return { action: 'dispatch', agent, reason: 'ready', setState: 'state:RUNNING' };
  }
  // Resume: explicit decision line from an allowed actor while waiting. Arbitrary text is never executed.
  if (event.name === 'issue_comment') {
    if (state !== 'state:WAITING_DECISION') return { action: 'noop', reason: 'not_waiting' };
    const m = /^DECISION (APPROVE|REJECT|HOLD)\s*$/m.exec(event.body || '');
    if (!m) return { action: 'noop', reason: 'no_decision_line' };
    if (m[1] === 'HOLD') return { action: 'label', setState: 'state:HOLD', reason: 'decision_hold' };
    // Resume re-applies the entry label the task was waiting with (kept in the checkpoint), so the same starter and ticket path runs.
    const entry = nativeLabel ?? (Object.hasOwn(ENTRY_LABELS, issue.entry ?? '') && ENTRY_LABELS[issue.entry] === agent ? issue.entry : null);
    if (entry && leaseLive) return refuse('lease_held');
    if (entry) return { action: 'native_restart', agent, nativeLabel: entry, reason: `resume_${m[1].toLowerCase()}`, setState: 'state:RUNNING' };
    if (config.realDispatch && !synthetic) return { action: 'noop', reason: 'entry_label_required' };
    return { action: 'dispatch', agent, reason: `resume_${m[1].toLowerCase()}`, setState: 'state:RUNNING' };
  }
  // Handoff: owner-agent label switched while not running.
  if (event.name === 'issues' && event.action === 'labeled' && event.label in AGENTS) {
    if (leaseLive) return refuse('lease_held');
    return { action: 'noop', reason: 'handoff_recorded' };
  }
  return { action: 'noop', reason: 'unhandled_event' };
}

/**
 * Fail-closed check of the webhook payload against the issues events API (GitHub's own record of who applied which label).
 * The issue AUTHOR is never consulted. Returns the event rebound to the API event id, or null when the record is missing or disagrees.
 */
export function resolveNativeEvent({ event, apiEvents }) {
  if (!event || !Array.isArray(apiEvents)) return null;
  const labeled = apiEvents.filter((e) => e?.event === 'labeled' && e.label?.name === event.label);
  const last = labeled[labeled.length - 1];
  if (!last || !last.actor?.login || last.actor.login !== event.actor || !Number.isInteger(last.id) || !last.created_at) return null;
  return { ...event, id: `native:${last.id}`, actor: last.actor.login, createdAt: last.created_at };
}
