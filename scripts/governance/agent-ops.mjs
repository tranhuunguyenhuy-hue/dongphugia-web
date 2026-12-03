// D08/D09 actuator (#535): acts on GitHub AS one agent App (attributable). Deterministic, no model call.
// Only allow-listed workflows and inputs; no free-form commands. The token is minted per run, masked, and revoked at the end.
import { installationToken, gh } from './github-app.mjs'
import { listEnvSecretNames } from './infra-probe.mjs'

const OWNER = 'tranhuunguyenhuy-hue'
const REPO = 'dongphugia-web'
// workflow file -> allowed input keys. Production writers are included: their own gates (policy, plan, drift, ledger) still decide.
export const WORKFLOWS = Object.freeze({
  'agent-identity-probe.yml': ['write_issue'],
  'agent-infra-probe.yml': ['probe_database', 'probe_writes'],
  'jira-archive.yml': ['mode'],
  'docs-inventory.yml': ['mode'],
  'repo-access-probe.yml': [],
  'credential-cleanup.yml': ['mode'],
  'm6-production-sql-apply.yml': ['approved_source_sha', 'operation', 'resume', 'plan_id', 'step_id', 'plan_digest', 'go_comment_id', 'go_prod'],
  'm3-admin-api-deploy.yml': ['approved_source_sha', 'operation', 'plan_id', 'step_id', 'plan_digest'],
  'm4-production-backup.yml': ['operation'],
  // Fixed Staging (the combined Worker on the `staging` Preview, never Production): build, publish and UAT-lock by an agent App.
  // Only the M3 operations are reachable (see INPUT_RULES); the workflow's own gates still decide (actor policy, exact main SHA,
  // green `quality`, UAT lock, plan TEST chain). The legacy M2 snapshot operations read Production and stay Owner-only.
  'v1-fixed-preview.yml': ['approved_source_sha', 'operation', 'uat_issue', 'plan_id', 'plan_digest'],
  // Project CA M1: heavy catalogue batches on the TEST project only (fixed target; see the workflow header). The staged upload is pinned by sha256.
  'm3-test-catalogue-import.yml': ['approved_source_sha', 'operation', 'upload_id', 'bundle_sha256', 'patch_id', 'payload_gz_b64', 'payload_sha256', 'uat_issue'],
})

// Per-workflow input shapes, checked in addition to the generic character filter, and inputs that must be present.
// A missing `operation` would fall back to the workflow default (`verify-read-access`, a legacy Production read), so it is required.
export const STAGING_OPERATIONS = Object.freeze(['prepare-m3', 'publish-m3', 'lock-uat'])
export const CATALOGUE_OPERATIONS = Object.freeze(['status', 'import', 'rollback-latest', 'discard', 'm2-status', 'm2-normalize', 'm2-apply-patch', 'm2-commercial', 'm2-legacy-values', 'm2-stage-upload', 'm2-stage-uploads', 'm2-apply-staged', 'm2-media-storage', 'm2-ingest-check', 'm2-ingest', 'm2-item-read', 'm2-rollback'])
// Every input is capped at 200 characters except the one small pinned payload of `m2-commercial` / `m2-legacy-values` (gzip + base64 of a few thousand short lines; GitHub allows 65,535 per dispatch input).
export const LONG_INPUTS = Object.freeze({ payload_gz_b64: 56000 })
export const INPUT_RULES = Object.freeze({
  'v1-fixed-preview.yml': {
    required: ['approved_source_sha', 'operation'],
    shape: {
      approved_source_sha: /^[0-9a-f]{40}$/,
      operation: (v) => STAGING_OPERATIONS.includes(v),
      uat_issue: /^[1-9][0-9]{0,6}$/,
      plan_id: /^[a-z0-9][a-z0-9-]{0,79}$/,
      plan_digest: /^[0-9a-f]{64}$/,
    },
  },
  'm3-test-catalogue-import.yml': {
    required: ['approved_source_sha', 'operation'],
    shape: {
      approved_source_sha: /^[0-9a-f]{40}$/,
      operation: (v) => CATALOGUE_OPERATIONS.includes(v),
      upload_id: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      bundle_sha256: /^[0-9a-f]{64}$/,
      patch_id: /^[1-9][0-9]{0,9}$/,
      payload_gz_b64: /^[A-Za-z0-9+/]+={0,2}$/,
      payload_sha256: /^[0-9a-f]{64}$/,
      uat_issue: /^[1-9][0-9]{0,6}$/,
    },
  },
})
const shapeOk = (rule, v) => (typeof rule === 'function' ? rule(v) : rule.test(v))

export function validateRequest({ agent, action, workflow, inputs, issue, body, name, value }) {
  if (!['claude', 'codex'].includes(agent)) return 'AGENT_INVALID'
  if (action === 'dispatch') {
    if (!Object.hasOwn(WORKFLOWS, workflow)) return 'WORKFLOW_NOT_ALLOWED'
    if (!inputs || typeof inputs !== 'object' || Array.isArray(inputs)) return 'INPUTS_INVALID'
    for (const [k, v] of Object.entries(inputs)) {
      if (!WORKFLOWS[workflow].includes(k)) return `INPUT_NOT_ALLOWED:${k}`
      if (typeof v !== 'string' || v.length > (LONG_INPUTS[k] ?? 200) || /[\r\n`$;|&<>]/.test(v)) return `INPUT_VALUE_INVALID:${k}`
    }
    const rules = INPUT_RULES[workflow]
    if (rules) {
      for (const k of rules.required) if (!Object.hasOwn(inputs, k)) return `INPUT_REQUIRED:${k}`
      for (const [k, v] of Object.entries(inputs)) if (rules.shape[k] && !shapeOk(rules.shape[k], v)) return `INPUT_VALUE_INVALID:${k}`
    }
    return null
  }
  if (action === 'comment') {
    if (!/^[1-9][0-9]{0,6}$/.test(String(issue ?? ''))) return 'ISSUE_INVALID'
    if (typeof body !== 'string' || !body.trim() || body.length > 20000) return 'BODY_INVALID'
    if (/@codex|@claude/i.test(body)) return 'AGENT_MENTION_NOT_ALLOWED' // only the dispatcher may summon an agent
    return null
  }
  if (action === 'variable') return name === 'AGENT_DISPATCH_ENABLED' && ['true', 'false'].includes(value) ? null : 'VARIABLE_NOT_ALLOWED' // the D08 kill switch only
  if (action === 'inventory') return null // read-only: secret NAMES and environment protection rules, never values
  return 'ACTION_INVALID'
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const env = process.env
  const req = { agent: env.AGENT, action: env.ACTION, workflow: env.WORKFLOW, inputs: JSON.parse(env.INPUTS_JSON || '{}'), issue: env.ISSUE, body: env.BODY, name: env.VAR_NAME, value: env.VAR_VALUE }
  const bad = validateRequest(req)
  if (bad) { console.log(`AGENT_OPS status=FAIL reason=${bad}`); process.exit(1) }
  const id = req.agent === 'claude' ? env.CLAUDE_AGENT_APP_ID : env.CODEX_AGENT_APP_ID
  const key = req.agent === 'claude' ? env.CLAUDE_AGENT_APP_KEY : env.CODEX_AGENT_APP_KEY
  let token
  try {
    ({ token } = await installationToken({ appId: id, privateKey: key, owner: OWNER, repo: REPO }))
    console.log(`::add-mask::${token}`)
    if (req.action === 'variable') {
      const vp = `/repos/${OWNER}/${REPO}/actions/variables/${req.name}`
      let r = await gh(vp, { token, method: 'PATCH', body: { name: req.name, value: req.value } })
      if (r.status === 404) r = await gh(`/repos/${OWNER}/${REPO}/actions/variables`, { token, method: 'POST', body: { name: req.name, value: req.value } })
      console.log(`AGENT_OPS status=${[200, 201, 204].includes(r.status) ? 'PASS' : 'FAIL'} agent=${req.agent} action=variable name=${req.name} value=${req.value} http=${r.status}`)
      process.exitCode = [200, 201, 204].includes(r.status) ? 0 : 1
    } else if (req.action === 'inventory') {
      const inv = await listEnvSecretNames(token)
      const prot = inv.__protection || {}
      delete inv.__protection
      for (const [env, names] of Object.entries(inv)) console.log(`INVENTORY ${env}: ${Array.isArray(names) ? names.join(', ') || '(none)' : names}${prot[env] ? ` | protection ${JSON.stringify(prot[env])}` : ''}`)
      console.log('AGENT_OPS status=PASS action=inventory')
      process.exitCode = 0
    } else {
      let r
      if (req.action === 'dispatch') r = await gh(`/repos/${OWNER}/${REPO}/actions/workflows/${req.workflow}/dispatches`, { token, method: 'POST', body: { ref: 'main', inputs: req.inputs } })
      else r = await gh(`/repos/${OWNER}/${REPO}/issues/${req.issue}/comments`, { token, method: 'POST', body: { body: req.body } })
      const ok = req.action === 'dispatch' ? r.status === 204 : r.status === 201
      console.log(`AGENT_OPS status=${ok ? 'PASS' : 'FAIL'} agent=${req.agent} action=${req.action} http=${r.status}${r.json?.html_url ? ` url=${r.json.html_url}` : ''}`)
      process.exitCode = ok ? 0 : 1
    }
  } catch (e) {
    console.log(`AGENT_OPS status=FAIL reason=${String(e.message).replace(/[A-Za-z0-9_-]{30,}/g, '[redacted]').slice(0, 80)}`)
    process.exitCode = 1
  } finally {
    if (token) await gh('/installation/token', { token, method: 'DELETE' }).catch(() => {})
  }
}
