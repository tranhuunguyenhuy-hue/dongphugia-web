// #535 D02/D09: versioned governance policy for release gates. One file, changed only by a reviewed PR.
// Fails closed to `legacy` (Owner-only, backup required) on any missing, unreadable or unexpected value.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { OWNER } from '../lib/repository-identity.mjs'

// Agent identities are code, not configuration: widening them needs a code review, not a JSON edit.
export const AGENT_APPS = Object.freeze(['dongphugia-claude-agent', 'dongphugia-codex-agent'])
export const AGENT_BOTS = Object.freeze(AGENT_APPS.map((s) => `${s}[bot]`))
export const LEGACY = Object.freeze({ mode: 'legacy', backupGate: 'required', stepApproval: 'separate-directive' })
export const POLICY_FILE = 'release/governance-policy.json'

export function parsePolicy(json) {
  if (!json || typeof json !== 'object' || json.schema !== 1) return LEGACY
  const mode = json.mode === 'autonomous' ? 'autonomous' : json.mode === 'legacy' ? 'legacy' : null
  const backupGate = json.backup_gate === 'waived-d09' ? 'waived-d09' : json.backup_gate === 'required' ? 'required' : null
  if (!mode || !backupGate) return LEGACY
  // step_approval: `automated` replaces the separate STEP-GO / ROLLBACK-GO comments by checks in code (D02/D09). Anything else = the old directives.
  const stepApproval = json.step_approval === 'automated' ? 'automated' : 'separate-directive'
  return Object.freeze({ mode, backupGate, stepApproval })
}

export function loadPolicy(root = process.cwd()) {
  try { return parsePolicy(JSON.parse(readFileSync(join(root, POLICY_FILE), 'utf8'))) } catch { return LEGACY }
}

// Immutable GitHub user ids of the two App bot accounts (from their own PRs #557/#558). A `[bot]` login cannot be registered by a person,
// and the id pins it further.
export const AGENT_BOT_IDS = Object.freeze({ 'dongphugia-claude-agent': 362957096, 'dongphugia-codex-agent': 362965348 })

/**
 * A comment written by one of the two agent Apps: Bot account, exact `<slug>[bot]` login and its immutable id. `performed_via_github_app`
 * is NOT required (#532: a workflow's token does not reliably receive it), but when present it must name the same App.
 */
export const isAgentAppComment = (c) => c?.user?.type === 'Bot'
  && AGENT_APPS.some((slug) => c?.user?.login === `${slug}[bot]` && c?.user?.id === AGENT_BOT_IDS[slug]
    && (c?.performed_via_github_app == null || c.performed_via_github_app.slug === slug))

const isOwner = (c) => c?.author_association === 'OWNER' && c?.user?.login === OWNER

/** Who may author release directives: the Owner always; the agent Apps only in autonomous mode. */
export const isReleaseAuthorComment = (c, policy = LEGACY) => isOwner(c) || (policy.mode === 'autonomous' && isAgentAppComment(c))

/** Who may dispatch release workflows: the Owner always; the agent Apps only in autonomous mode. */
export const isAllowedReleaseActor = (actor, policy = LEGACY) => actor === OWNER || (policy.mode === 'autonomous' && AGENT_BOTS.includes(actor))

/** True only for an autonomous policy that asks for code-enforced step safety instead of separate STEP-GO / ROLLBACK-GO comments. */
export const stepApprovalAutomated = (policy = LEGACY) => policy.mode === 'autonomous' && policy.stepApproval === 'automated'

export const backupWaived = (policy = LEGACY) => policy.mode === 'autonomous' && policy.backupGate === 'waived-d09'

// CLI for workflows: `actor <login>` exits 1 unless allowed; `backup-waived` exits 0 only when waived. Prints one status line.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const policy = loadPolicy()
  const [cmd, arg] = process.argv.slice(2)
  if (cmd === 'actor') {
    const ok = isAllowedReleaseActor(arg, policy)
    console.log(`GOVERNANCE status=${ok ? 'PASS' : 'FAIL'} stage=actor mode=${policy.mode} actor=${arg}`)
    process.exit(ok ? 0 : 1)
  }
  if (cmd === 'backup-waived') {
    const w = backupWaived(policy)
    console.log(`GOVERNANCE backup_gate=${w ? 'waived-d09' : 'required'} mode=${policy.mode}`)
    process.exit(w ? 0 : 1)
  }
  console.log('GOVERNANCE status=FAIL reason=usage')
  process.exit(2)
}
