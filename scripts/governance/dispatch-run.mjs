// D08 runtime wiring (#535): turns a GitHub event into a dispatcher decision and applies it as the Claude agent App.
// Deterministic, no model call. Refuses unless the repository variable AGENT_DISPATCH_ENABLED is 'true' (workflow `if`).
import { readFileSync } from 'node:fs'
import { installationToken, gh } from './github-app.mjs'
import { run } from './apply-decision.mjs'
import { AGENT_BOTS, ENTRY_LABELS, NATIVE_LABELS, SYNTHETIC_LABEL, resolveNativeEvent } from './dispatch.mjs'
import { realDispatchEnabled } from './real-dispatch.mjs'

const OWNER = 'tranhuunguyenhuy-hue'
const REPO = 'dongphugia-web'
export const ALLOWED_ACTORS = Object.freeze([OWNER, ...Object.values(AGENT_BOTS)])

/** Pure: GitHub webhook payload -> dispatcher event (or null when the event is not one we act on). */
export function buildEvent({ name, payload, now, runId }) {
  const actor = payload?.sender?.login
  if (name === 'issues' && payload.action === 'labeled') {
    return { issueNumber: payload.issue.number, event: { id: `issues:${payload.issue.number}:${payload.label?.name}:${payload.issue.updated_at}`, name, action: 'labeled', label: payload.label?.name, actor, createdAt: payload.issue.updated_at } }
  }
  if (name === 'issue_comment' && payload.action === 'created' && !payload.issue?.pull_request) {
    return { issueNumber: payload.issue.number, event: { id: `comment:${payload.comment.id}`, name, action: 'created', actor, body: payload.comment.body, createdAt: payload.comment.created_at } }
  }
  // Test fixture only: the Claude App applies the native trigger label (an App-originated labeled event). run-time check requires test:synthetic.
  if (name === 'workflow_dispatch' && payload?.inputs?.action === 'native-test-label') {
    const { issue, agent = 'claude' } = payload.inputs
    const labelOnly = `dispatch:${agent}-test`
    return /^[1-9][0-9]{0,6}$/.test(issue ?? '') && Object.hasOwn(NATIVE_LABELS, labelOnly) ? { issueNumber: Number(issue), labelOnly } : null
  }
  // Manual watchdog for ONE issue; run() refuses it unless the issue carries the synthetic label.
  if (name === 'workflow_dispatch' && /^[1-9][0-9]{0,6}$/.test(payload?.inputs?.issue ?? '')) return { issueNumber: Number(payload.inputs.issue), event: { id: `manual:${runId}`, name: 'schedule', manual: true, actor, createdAt: now } }
  if (name === 'schedule') return { issueNumber: null, event: { id: `schedule:${now.slice(0, 13)}:${runId}`, name, actor: OWNER, createdAt: now } }
  return null
}

function client(token) {
  const base = `/repos/${OWNER}/${REPO}`
  const must = (r, ok, what) => { if (!ok.includes(r.status)) throw new Error(`${what}_${r.status}`); return r.json }
  return {
    getIssue: async (n) => must(await gh(`${base}/issues/${n}`, { token }), [200], 'issue'),
    listComments: async (n) => { const out = []; for (let p = 1; p < 20; p++) { const page = must(await gh(`${base}/issues/${n}/comments?per_page=100&page=${p}`, { token }), [200], 'comments'); out.push(...page); if (page.length < 100) break } return out },
    listEvents: async (n) => { const out = []; for (let p = 1; p < 10; p++) { const page = must(await gh(`${base}/issues/${n}/events?per_page=100&page=${p}`, { token }), [200], 'events'); out.push(...page); if (page.length < 100) break } return out },
    addLabel: async (n, l) => must(await gh(`${base}/issues/${n}/labels`, { token, method: 'POST', body: { labels: [l] } }), [200], 'addlabel'),
    removeLabel: async (n, l) => { const r = await gh(`${base}/issues/${n}/labels/${encodeURIComponent(l)}`, { token, method: 'DELETE' }); if (![200, 404].includes(r.status)) throw new Error(`rmlabel_${r.status}`) },
    comment: async (n, b) => must(await gh(`${base}/issues/${n}/comments`, { token, method: 'POST', body: { body: b } }), [201], 'comment'),
    editComment: async (id, b) => must(await gh(`${base}/issues/comments/${id}`, { token, method: 'PATCH', body: { body: b } }), [200], 'edit'),
    listRunning: async () => must(await gh(`${base}/issues?state=open&labels=${encodeURIComponent('state:RUNNING')}&per_page=50`, { token }), [200], 'running').filter((i) => !i.pull_request).map((i) => i.number),
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const env = process.env
  const now = new Date().toISOString()
  const payload = env.GITHUB_EVENT_PATH ? JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8')) : {}
  const built = buildEvent({ name: env.GITHUB_EVENT_NAME, payload, now, runId: env.GITHUB_RUN_ID })
  if (!built) { console.log('DISPATCH status=SKIP reason=event_not_handled'); process.exit(0) }
  let token
  try {
    ({ token } = await installationToken({ appId: env.CLAUDE_AGENT_APP_ID, privateKey: env.CLAUDE_AGENT_APP_KEY, owner: OWNER, repo: REPO }))
    console.log(`::add-mask::${token}`)
    const c = client(token)
    const config = { allowedActors: ALLOWED_ACTORS, killSwitch: false, now, realDispatch: realDispatchEnabled() }
    const targets = built.issueNumber ? [built.issueNumber] : await c.listRunning()
    for (const n of targets) {
      if (built.labelOnly) {
        const labels = (await c.getIssue(n)).labels.map((l) => (typeof l === 'string' ? l : l.name))
        if (!labels.includes(SYNTHETIC_LABEL)) { console.log(`DISPATCH issue=${n} label=refuse reason=not_synthetic`); continue }
        if (labels.includes(built.labelOnly)) await c.removeLabel(n, built.labelOnly)
        await c.addLabel(n, built.labelOnly)
        console.log(`DISPATCH issue=${n} label=applied_by_app name=${built.labelOnly}`)
        continue
      }
      let event = built.event
      // Native-trigger label: rebind to GitHub's own events record (actual sender, exact label, event id); fail closed when it disagrees.
      if (event.name === 'issues' && event.action === 'labeled' && Object.hasOwn(ENTRY_LABELS, event.label)) {
        event = resolveNativeEvent({ event, apiEvents: await c.listEvents(n) })
        if (!event) { console.log(`DISPATCH issue=${n} event=issues decision=refuse reason=sender_mismatch`); continue }
      }
      const { decision } = await run({ event, issueNumber: n, client: c, config })
      console.log(`DISPATCH issue=${n} event=${event.name} decision=${decision.action} reason=${decision.reason}${decision.agent ? ` agent=${decision.agent}` : ''}`)
    }
  } catch (e) { console.log(`DISPATCH status=FAIL reason=${String(e.message).replace(/[A-Za-z0-9_-]{30,}/g, '[redacted]').slice(0, 60)}`); process.exitCode = 1 }
  finally { if (token) await gh('/installation/token', { token, method: 'DELETE' }).catch(() => {}) }
}
