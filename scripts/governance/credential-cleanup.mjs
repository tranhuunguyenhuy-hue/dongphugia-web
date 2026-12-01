// D09 (#535): Owner-approved removal of unused credentials, with proof of non-dependence first. Names only, never values.
// A target is deleted only when (1) no runnable workflow references it (except a named, spent workflow), (2) it is not on the PRESERVE list
// (recovery keys, recovery pointers, anything still used), and (3) it exists. The result is re-read and written to the private archive.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { installationToken, gh } from './github-app.mjs'

const OWNER = 'tranhuunguyenhuy-hue'
const REPO = 'dongphugia-web'
const ARCHIVE = 'dongphugia-governance-archive'

export const TARGETS = Object.freeze([
  { scope: 'repo', name: 'DATABASE_URL', priority: 'P1' },
  { scope: 'repo', name: 'DIRECT_URL', priority: 'P1' },
  { scope: 'repo', name: 'MIGRATION_PREVIEW_DATABASE_URL', priority: 'P1' },
  { scope: 'env', env: 'prod-read-audit', name: 'PROD_READ_AUDIT_DATABASE_URL', priority: 'P1', spentIn: ['prod-read-audit.yml'] },
  { scope: 'env', env: 'runtime-backup', name: 'SUPABASE_RUNTIME_MIGRATION_URL', priority: 'P2' },
  { scope: 'env', env: 'runtime-backup', name: 'SUPABASE_REHOME_DATABASE_URL', priority: 'P2' },
  { scope: 'env', env: 'runtime-backup', name: 'SUPABASE_RUNTIME_DATABASE_URL', priority: 'P2' },
  { scope: 'env', env: 'runtime-backup', name: 'SUPABASE_MANAGEMENT_TOKEN', priority: 'P2' },
  { scope: 'env', env: 'runtime-backup', name: 'B11_VAULT_CONTENTS_TOKEN', priority: 'P2' },
  { scope: 'env', env: 'catalogue-direct-migration', name: 'DIRECT_VAULT_TOKEN', priority: 'P2' },
  { scope: 'env', env: 'catalogue-direct-migration', name: 'DIRECT_SOURCE_DATABASE_URL', priority: 'P2' },
  { scope: 'env', env: 'catalogue-direct-migration', name: 'DIRECT_SOURCE_CA', priority: 'P2' },
  { scope: 'env', env: 'catalogue-direct-migration', name: 'DIRECT_TARGET_IMPORT_DATABASE_URL', priority: 'P2' },
  { scope: 'env', env: 'catalogue-direct-migration', name: 'DIRECT_TARGET_READ_DATABASE_URL', priority: 'P2' },
  { scope: 'repo', name: 'CLOUDFLARE_READONLY_DISCOVERY_TOKEN', priority: 'P3' },
  // #535 D06: the dedicated Jira export token was revoked by the Owner after the verified archive (comment 7288747741); the export is spent.
  { scope: 'env', env: 'agent-orchestration', name: 'JIRA_API_TOKEN', priority: 'P1', spentIn: ['jira-archive.yml'] },
  { scope: 'env', env: 'agent-orchestration', name: 'JIRA_EMAIL', priority: 'P1', spentIn: ['jira-archive.yml'] },
  { scope: 'env', env: 'agent-orchestration', name: 'JIRA_SITE', priority: 'P1', spentIn: ['jira-archive.yml'] },
])

// Recovery keys and pointers, and credentials that a runnable workflow still uses: never deleted by this tool.
export const PRESERVE = Object.freeze(new Set([
  'BACKUP_AGE_PRIVATE_KEY', 'B11_RECOVERY_AGE_IDENTITY', 'DIRECT_CHECKPOINT_AGE_IDENTITY', 'DIRECT_VAULT_REPOSITORY',
  'M4_BACKUP_DATABASE_URL', 'M4_BACKUP_READER_DATABASE_URL', 'M6_OPERATOR_DATABASE_URL', 'M6_CLOUDFLARE_HYPERDRIVE_TOKEN',
  'DIRECT_TARGET_CA', 'M2_PUBLIC_READ_DATABASE_URL', 'CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'M3_ADMIN_API_HMAC_SECRET',
]))

/** Pure: workflow texts -> Map(secret name -> Set(workflow file)). */
export function references(workflows) {
  const out = new Map()
  for (const [file, text] of Object.entries(workflows)) for (const m of text.matchAll(/secrets\.([A-Z0-9_]+)/g)) { if (!out.has(m[1])) out.set(m[1], new Set()); out.get(m[1]).add(file) }
  return out
}

/** Pure: decide per target. `present` = Set of `scope|env|name` that exist. */
export function plan({ targets = TARGETS, refs, present }) {
  return targets.map((t) => {
    const id = `${t.scope}|${t.env ?? ''}|${t.name}`
    const users = [...(refs.get(t.name) ?? [])]
    const blocking = users.filter((f) => !(t.spentIn ?? []).includes(f))
    let decision = 'delete'
    if (PRESERVE.has(t.name)) decision = 'refuse-preserved'
    else if (blocking.length) decision = 'refuse-referenced'
    else if (!present.has(id)) decision = 'skip-absent'
    return { ...t, id, decision, referenced_by: blocking }
  })
}

const loadWorkflows = (root = '.') => Object.fromEntries(readdirSync(join(root, '.github/workflows')).filter((f) => f.endsWith('.yml')).map((f) => [f, readFileSync(join(root, '.github/workflows', f), 'utf8')]))
const path = (t) => (t.scope === 'repo' ? `/repos/${OWNER}/${REPO}/actions/secrets/${t.name}` : `/repos/${OWNER}/${REPO}/environments/${encodeURIComponent(t.env)}/secrets/${t.name}`)

if (import.meta.url === `file://${process.argv[1]}`) {
  const env = process.env
  const say = (l) => { console.log(l); if (env.GITHUB_STEP_SUMMARY) import('node:fs').then((fs) => fs.appendFileSync(env.GITHUB_STEP_SUMMARY, `${l}\n`)) }
  const apply = env.MODE === 'apply'
  let token
  try {
    ({ token } = await installationToken({ appId: env.CLAUDE_AGENT_APP_ID, privateKey: env.CLAUDE_AGENT_APP_KEY, owner: OWNER, repo: REPO }))
    console.log(`::add-mask::${token}`)
    const present = new Set()
    for (const t of TARGETS) if ((await gh(path(t), { token })).status === 200) present.add(`${t.scope}|${t.env ?? ''}|${t.name}`)
    const rows = plan({ refs: references(loadWorkflows()), present })
    for (const r of rows) {
      if (r.decision === 'delete' && apply) {
        const d = await gh(path(r), { token, method: 'DELETE' })
        const after = await gh(path(r), { token })
        r.result = d.status === 204 && after.status === 404 ? 'deleted-verified' : `FAILED delete=${d.status} after=${after.status}`
      } else r.result = r.decision === 'delete' ? 'would-delete (dry-run)' : r.decision
      say(`CRED ${r.priority} ${r.scope}${r.env ? `:${r.env}` : ''} ${r.name} -> ${r.result}${r.referenced_by.length ? ` (referenced by ${r.referenced_by.join(',')})` : ''}`)
    }
    if (apply) {
      const record = JSON.stringify({ schema: 1, kind: 'credential-cleanup', run: env.GITHUB_RUN_ID, at: new Date().toISOString(), approval: '#535 Owner approval: P1-P3 and 5 variables, recovery keys preserved', rows: rows.map(({ id, priority, decision, result, referenced_by }) => ({ id, priority, decision, result, referenced_by })) }, null, 2) + '\n'
      const w = await gh(`/repos/${OWNER}/${ARCHIVE}/contents/governance/credential-cleanup/${env.GITHUB_RUN_ID}.json`, { token, method: 'PUT', body: { message: 'Credential cleanup record', content: Buffer.from(record).toString('base64'), branch: 'main' } })
      say(`CRED record written http=${w.status}`)
    }
    process.exitCode = rows.some((r) => String(r.result).startsWith('FAILED')) ? 1 : 0
  } catch (e) { say(`CRED status=FAIL reason=${String(e.message).replace(/[A-Za-z0-9_-]{30,}/g, '[redacted]').slice(0, 50)}`); process.exitCode = 1 }
  finally { if (token) await gh('/installation/token', { token, method: 'DELETE' }).catch(() => {}) }
}
