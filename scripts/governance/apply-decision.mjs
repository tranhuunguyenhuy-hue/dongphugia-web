// D08 dispatcher runtime (#535). Reads the GitHub event + issue state, calls decide(), applies the result.
// Deterministic, no model call. State = labels + one checkpoint comment written by an agent App bot.
import { decide, LIMITS, STATES, NATIVE_LABELS, AGENT_BOTS, SYNTHETIC_LABEL } from './dispatch.mjs';

export const MARKER = '<!-- d08:state ';
export const SYNTHETIC_LEASE_MINUTES = 2 // only ever applied to issues that carry the synthetic label
// Real App slugs verified by the identity probe (run 46374700279).
export const STATE_BOTS = Object.values(AGENT_BOTS);
export const DISPATCH_LINE = { claude: '@claude', codex: '@codex' };

export function readCheckpoint(comments) {
  // Only checkpoints written by the agent Apps count, so a human or a third party cannot forge a lease or a processed-id list.
  const mine = comments.filter((c) => STATE_BOTS.includes(c.user?.login) && c.body?.startsWith(MARKER));
  const last = mine[mine.length - 1];
  if (!last) return { id: null, state: { processedEventIds: [], lease: null, attempts: 0, entry: null } };
  try {
    const s = JSON.parse(last.body.slice(MARKER.length, last.body.indexOf(' -->')));
    return { id: last.id, state: { processedEventIds: s.processedEventIds || [], lease: s.lease || null, attempts: s.attempts || 0, entry: typeof s.entry === 'string' ? s.entry : null } };
  } catch {
    return { id: last.id, state: null }; // corrupt => fail closed
  }
}

export function plan({ decision, labels, checkpoint, event, now, issueNumber, leaseMinutes = LIMITS.leaseMinutes }) {
  const ops = [];
  const tail = [];
  const next = { ...checkpoint, processedEventIds: [...checkpoint.processedEventIds, event.id].slice(-50) };
  // The native starter fires on ANY labeled event of an issue that carries its trigger label (observed on #567/#588). On completion and
  // before a restart the trigger label is removed FIRST, so the dispatcher's own state labels start no extra (fail-closed) session.
  if (['complete', 'native_restart'].includes(decision.action) && decision.nativeLabel && labels.includes(decision.nativeLabel)) {
    ops.push({ op: 'removeLabel', label: decision.nativeLabel });
  }
  if (decision.setState) {
    for (const l of labels) if (STATES.includes(l) && l !== decision.setState) ops.push({ op: 'removeLabel', label: l });
    if (!labels.includes(decision.setState)) ops.push({ op: 'addLabel', label: decision.setState });
  }
  if (decision.action === 'dispatch') {
    next.attempts = decision.native ? checkpoint.attempts + 1 : decision.reason === 'lease_expired_retry' ? checkpoint.attempts + 1 : 1;
    next.lease = { agent: decision.agent, expiresAt: new Date(Date.parse(now) + leaseMinutes * 60000).toISOString() };
    if (decision.native) next.lease.nativeEvent = event.id;
    ops.push({ op: 'comment', body: decision.native
      ? `D08 native dispatch ticket (${decision.reason}) for #${issueNumber}: event ${event.id}, actor ${event.actor}, lease until ${next.lease.expiresAt}. This comment starts nothing; the native trigger starts the session, which must verify this ticket before it reports.`
      : `${DISPATCH_LINE[decision.agent]} D08 dispatch (${decision.reason}) for #${issueNumber}. Work only on this issue's scope; post a checkpoint before stopping. Lease until ${next.lease.expiresAt}.` });
  }
  if (decision.action === 'complete') { next.lease = null; next.attempts = 0; next.entry = decision.waiting ? decision.nativeLabel : null; }
  if (decision.action === 'native_restart') next.entry = null;
  if (decision.action === 'native_restart') {
    next.lease = null; // the native event this restart produces writes its own ticket (and counts the attempt)
    // The label events are applied LAST: the dispatcher keeps one pending run per issue, so any event generated after the trigger label
    // (a comment, a state label) would replace its run and the restart would be lost (seen in the E2E, runs cancelled on #567).
    tail.push({ op: 'addLabel', label: decision.nativeLabel });
    ops.push({ op: 'comment', body: `D08 native restart (${decision.reason}) for #${issueNumber}: trigger label re-applied by the App. This comment starts nothing; the resulting native event needs its own ticket.` });
  }
  if (decision.action === 'escalate') {
    next.lease = null;
    ops.push({ op: 'comment', body: `@tranhuunguyenhuy-hue D08 escalation (${decision.reason}) on #${issueNumber}: task set to HOLD. Owner/PM decision needed.` });
  }
  // Only decisions that change state persist a checkpoint; a refusal or a no-op writes nothing, so bot-authored events cannot loop.
  if (!['refuse', 'noop'].includes(decision.action)) ops.push({ op: 'checkpoint', body: `${MARKER}${JSON.stringify(next)} -->` });
  ops.push(...tail);
  return ops;
}

export async function run({ event, issueNumber, client, config }) {
  const issue = await client.getIssue(issueNumber);
  const labels = issue.labels.map((l) => (typeof l === 'string' ? l : l.name));
  const cp = readCheckpoint(await client.listComments(issueNumber));
  if (!cp.state) return { decision: { action: 'refuse', reason: 'corrupt_checkpoint' }, ops: [] };
  const decision = decide({ event, issue: { labels, ...cp.state }, config });
  // A short lease exists only so the end-to-end test can exercise expiry, retry and takeover with real events; real tasks always get the full lease.
  const synthetic = labels.includes(SYNTHETIC_LABEL)
  const nativeTest = labels.some((l) => l in NATIVE_LABELS)
  if (event.manual && !synthetic) return { decision: { action: 'refuse', reason: 'manual_run_only_for_synthetic_issues' }, ops: [] }
  const ops = plan({ decision, labels, checkpoint: cp.state, event, now: config.now, issueNumber, leaseMinutes: nativeTest ? (synthetic ? LIMITS.nativeSyntheticLeaseMinutes : LIMITS.nativeTestLeaseMinutes) : synthetic ? SYNTHETIC_LEASE_MINUTES : LIMITS.leaseMinutes });
  for (const o of ops) {
    if (o.op === 'addLabel') await client.addLabel(issueNumber, o.label);
    if (o.op === 'removeLabel') await client.removeLabel(issueNumber, o.label);
    if (o.op === 'comment') await client.comment(issueNumber, o.body);
    if (o.op === 'checkpoint') await (cp.id ? client.editComment(cp.id, o.body) : client.comment(issueNumber, o.body));
  }
  return { decision, ops };
}
