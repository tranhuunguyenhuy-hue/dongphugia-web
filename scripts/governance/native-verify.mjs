// D08 native-trigger session verification and claim (#535, PM directive 7282135714). The cloud session started by the
// native `issues.labeled` routine runs this BEFORE doing anything. It trusts GitHub's own records only: the issues events API for the
// actual sender and the exact label, and the bot-authored checkpoint for the dispatch ticket. The issue AUTHOR is never consulted.
// Any missing, unreadable or ambiguous input is a REFUSE (fail closed). The kill switch needs no variable access: with dispatch OFF
// the dispatcher writes no ticket, so the session refuses.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readCheckpoint } from './apply-decision.mjs'
import { AGENTS, AGENT_BOTS, ENTRY_LABELS, REAL_LABELS, SYNTHETIC_LABEL, nativeReportEvent } from './dispatch.mjs'

export const CLAIM_MARKER = '<!-- d08:native-claim '

/**
 * Single-execution claim. GitHub delivered one label event to TWO sessions in the E2E (#567), and both verified before either reported.
 * Each verified session posts one claim comment as the App; the claim with the lowest comment id for the event wins, the others stop.
 * @returns {'pending'|'winner'|'loser'} pending = this session's own claim is not visible yet.
 */
export function claimStatus({ comments, eventId, nonce, agent }) {
  const prefix = `${CLAIM_MARKER}${eventId} `
  const claims = comments.filter((c) => c.user?.login === AGENT_BOTS[agent] && Number.isSafeInteger(c.id) && c.body?.startsWith(prefix) && /^[a-z0-9-]+ -->$/.test(c.body.slice(prefix.length)))
  const own = claims.find((c) => c.body === `${prefix}${nonce} -->`)
  if (!own) return 'pending'
  return claims.every((c) => c.id >= own.id) ? 'winner' : 'loser'
}
const ALLOWED = ['tranhuunguyenhuy-hue', 'dongphugia-claude-agent[bot]', 'dongphugia-codex-agent[bot]']

/** Pure. @returns {{verdict:'PASS'|'REFUSE', reason:string, eventId?:string, agent?:string, leaseExpiresAt?:string}} */
export function verifyNativeSession({ issue, events, comments, now, allowedActors = ALLOWED, maxAgeMin = 30, agent = 'claude', leaseEvent = null }) {
  const refuse = (reason) => ({ verdict: 'REFUSE', reason })
  if (!issue || !Array.isArray(events) || !Array.isArray(comments)) return refuse('metadata_unavailable')
  const labels = (issue.labels || []).map((l) => (typeof l === 'string' ? l : l.name))
  if (labels.includes('ops:stop')) return refuse('kill_switch')
  if (labels.includes('state:HOLD')) return refuse('hold')
  if (labels.includes('state:DONE')) return refuse('already_done')
  const present = Object.keys(ENTRY_LABELS).filter((l) => labels.includes(l))
  if (present.length > 1) return refuse('owner_agent_not_unique')
  const native = present[0]
  if (!native) return refuse('label_not_present')
  const real = Object.hasOwn(REAL_LABELS, native)
  // TEST labels act only on synthetic fixtures; real labels never on one (the dispatcher enforces the same and the real-dispatch switch).
  if (!real && !labels.includes(SYNTHETIC_LABEL)) return refuse('not_synthetic')
  if (real && labels.includes(SYNTHETIC_LABEL)) return refuse('real_label_on_synthetic')
  if (real && Object.keys(AGENTS).filter((l) => labels.includes(l)).length !== 1) return refuse('owner_agent_not_unique')
  if (ENTRY_LABELS[native] !== agent) return refuse('wrong_agent') // a Claude session never acts on a Codex task, and the reverse
  if (labels.some((l) => Object.hasOwn(AGENTS, l) && AGENTS[l] !== agent)) return refuse('wrong_agent')
  const labeled = events.filter((e) => e?.event === 'labeled' && e.label?.name === native)
  const last = labeled[labeled.length - 1]
  if (!Number.isSafeInteger(last?.id)) return refuse('no_trigger_event')
  if (!last.actor?.login || !allowedActors.includes(last.actor.login)) return refuse('actor_not_allowed')
  const age = (Date.parse(now) - Date.parse(last.created_at)) / 60000
  // Freshness is an initial-entry guard, not the lifetime of an issued lease.
  // A recheck must be bound to the exact current event, never a new claim.
  if (!Number.isFinite(age) || age < 0) return refuse('stale_event')
  const eventId = `native:${last.id}`
  if (leaseEvent === null) {
    if (age > maxAgeMin) return refuse('stale_event')
  } else {
    if (!/^native:[0-9]+$/.test(leaseEvent) || eventId !== leaseEvent) return refuse('event_changed')
    if (issue.state === 'closed') return refuse('already_done')
    if (real && (labels.filter((l) => /^state:/.test(l)).length !== 1 || !labels.includes('state:RUNNING'))) return refuse('state_mismatch')
  }
  const cp = readCheckpoint(comments)
  if (!cp.state) return refuse('corrupt_checkpoint')
  const lease = cp.state.lease
  if (!cp.state.processedEventIds.includes(eventId) || !lease || lease.nativeEvent !== eventId) return refuse('no_dispatch_ticket')
  if (lease.agent !== ENTRY_LABELS[native]) return refuse('ticket_agent_mismatch')
  if (!(Date.parse(lease.expiresAt) > Date.parse(now))) return refuse('lease_expired')
  if (comments.some((c) => c.user?.login === AGENT_BOTS[agent] && nativeReportEvent(c.body) === eventId)) return refuse('already_reported')
  return { verdict: 'PASS', reason: 'ticket_valid', eventId, agent: lease.agent, leaseExpiresAt: lease.expiresAt }
}

/** Lease recheck (`--lease native:<id>`), run before every write: the ticket this session claimed is still the current one and live. */
export const leaseStillCurrent = (r, eventId) => /^native:[0-9]+$/.test(eventId ?? '') && r?.verdict === 'PASS' && r.eventId === eventId

// Session proof is generated and retained by the caller in its own local context.
 // Only its SHA-256 commitment goes to GitHub; copying a public claim cannot prove possession.
export const claimCommitment = (proof) => typeof proof === 'string' && /^[0-9a-f]{64}$/.test(proof)
  ? createHash('sha256').update('d08-session-v1:' + proof).digest('hex')
  : null

export function verifyClaimedLease(input, proof) {
  if (!claimCommitment(proof)) return { verdict: 'REFUSE', reason: 'session_proof_missing' }
  if (!/^native:[0-9]+$/.test(input.leaseEvent ?? '')) return { verdict: 'REFUSE', reason: 'event_changed' }
  const result = verifyNativeSession(input)
  if (!leaseStillCurrent(result, input.leaseEvent)) return result.verdict === 'REFUSE' ? result : { verdict: 'REFUSE', reason: 'event_changed' }
  const status = claimStatus({ comments: input.comments, eventId: input.leaseEvent, nonce: claimCommitment(proof), agent: result.agent })
  if (status !== 'winner') return { verdict: 'REFUSE', reason: status === 'loser' ? 'duplicate_session_lost_claim' : 'session_claim_unverified' }
  return result
}

// The session can start faster than the dispatcher run writes the ticket (observed: 6 s vs ~20 s on an App-originated event), so a
// missing ticket is re-checked a bounded number of times. Only that one reason waits; every other refusal is immediate.
export const WAIT = { attempts: 12, intervalMs: 10000 }
export const shouldWait = (r) => r.verdict === 'REFUSE' && r.reason === 'no_dispatch_ticket'

export function listApiItems(path, run = execFileSync) {
  // Emit one JSON value per line on every page, including on gh versions without --slurp.
  const rows = run('gh', [
    'api', '--paginate', '--jq',
    'if type == "array" then .[] | @json else error("Expected a GitHub API array page") end',
    path,
  ], { encoding: 'utf8', timeout: 60000 }).trimEnd()
  return rows === '' ? [] : rows.split('\n').map((row) => JSON.parse(row))
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const n = process.argv[2]
  const rest = process.argv.slice(3)
  const li = rest.indexOf('--lease')
  const leaseEvent = li >= 0 ? rest[li + 1] : null
  const agent = rest.filter((a, i) => li < 0 || (i !== li && i !== li + 1))[0] ?? 'claude' // the current Claude routine prompt passes no agent
  if (!['claude', 'codex'].includes(agent)) { console.log('NATIVE_VERIFY verdict=REFUSE reason=bad_agent'); process.exit(1) }
  if (!/^[1-9][0-9]{0,6}$/.test(n ?? '')) { console.log('NATIVE_VERIFY verdict=REFUSE reason=bad_issue_number'); process.exit(1) }
  const proof = process.env.D08_CLAIM_PROOF
  const commitment = claimCommitment(proof)
  if (!commitment) { console.log('NATIVE_VERIFY verdict=REFUSE reason=session_proof_missing'); process.exit(1) }
  let r
  const base = `repos/tranhuunguyenhuy-hue/dongphugia-web/issues/${n}`
  const readInput = () => ({ issue: JSON.parse(execFileSync('gh', ['api', base], { encoding: 'utf8', timeout: 60000 })), events: listApiItems(`${base}/events?per_page=100`), comments: listApiItems(`${base}/comments?per_page=100`), now: new Date().toISOString(), agent, leaseEvent })
  const verify = () => verifyNativeSession(readInput())
  if (li >= 0) {
    // Lease recheck before a write: read-only, no wait, no claim. PASS only while this exact ticket is current and its lease is live.
    let c
    try { c = verifyClaimedLease(readInput(), proof) } catch { c = { verdict: 'REFUSE', reason: 'metadata_unavailable' } }
    const ok = leaseStillCurrent(c, leaseEvent)
    console.log(`NATIVE_VERIFY issue=${n} mode=lease verdict=${ok ? 'PASS' : 'REFUSE'} reason=${ok ? 'lease_current' : c.verdict === 'PASS' ? 'event_changed' : c.reason}`)
    process.exit(ok ? 0 : 1)
  }
  for (let i = 0; i < WAIT.attempts; i++) {
    try {
      r = verify()
    } catch { r = { verdict: 'REFUSE', reason: 'metadata_unavailable' } }
    if (!shouldWait(r) || i === WAIT.attempts - 1) break
    await new Promise((res) => setTimeout(res, WAIT.intervalMs))
  }
  if (r.verdict === 'PASS') {
    const nonce = commitment
    try {
      execFileSync('gh', ['api', '-X', 'POST', 'repos/tranhuunguyenhuy-hue/dongphugia-web/actions/workflows/agent-ops.yml/dispatches', '-f', 'ref=main', '-f', `inputs[agent]=${agent}`, '-f', 'inputs[action]=comment', '-f', `inputs[issue]=${n}`, '-f', `inputs[body]=${CLAIM_MARKER}${r.eventId} ${nonce} -->`], { encoding: 'utf8', timeout: 60000 })
      let status = 'pending'
      for (let i = 0; i < 18 && status === 'pending'; i++) {
        await new Promise((res) => setTimeout(res, 5000))
        status = claimStatus({ comments: listApiItems(`${base}/comments?per_page=100`), eventId: r.eventId, nonce, agent })
      }
      if (status !== 'winner') r = { verdict: 'REFUSE', reason: status === 'loser' ? 'duplicate_session_lost_claim' : 'claim_unavailable' }
      else {
        const current = verifyClaimedLease({ ...readInput(), leaseEvent: r.eventId }, proof)
        r = current
      }
    } catch { r = { verdict: 'REFUSE', reason: 'claim_unavailable' } }
  }
  console.log(`NATIVE_VERIFY issue=${n} verdict=${r.verdict} reason=${r.reason}${r.eventId ? ` event=${r.eventId} agent=${r.agent} lease_until=${r.leaseExpiresAt}` : ''}`)
  process.exit(r.verdict === 'PASS' ? 0 : 1)
}
