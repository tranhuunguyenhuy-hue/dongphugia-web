// D06 (#535): export Jira project DPG into the PRIVATE archive repo, server side. No Jira content passes through chat or the public repo.
// Read-only against Jira. Writes only under jira/<PROJECT>/ in the archive repo. Never prints Jira content, tokens or raw errors.
import { createHash } from 'node:crypto'
import { installationToken, gh } from './github-app.mjs'

/** Accepts `site.atlassian.net`, `https://site.atlassian.net/` and `https://site.atlassian.net/jira/...`; returns the bare host or null. */
export function normalizeSite(raw) {
  const m = String(raw ?? '').trim().match(/^(?:https?:\/\/)?([a-z0-9][a-z0-9-]*(?:\.[a-z0-9][a-z0-9-]*)+)(?::\d+)?(?:[/?#].*)?$/i)
  return m ? m[1].toLowerCase() : null
}
/** Safe description of the raw value for diagnostics: its shape, never the value. */
export function siteShape(raw) {
  const s = String(raw ?? '').trim()
  if (!s) return 'empty'
  return [/^https?:\/\//i.test(s) ? 'protocol' : 'no-protocol', /\/[^/]/.test(s.replace(/^https?:\/\//i, '')) ? 'path' : 'no-path', /\s/.test(s) ? 'whitespace' : 'no-whitespace', s.includes('.') ? 'dotted' : 'no-dot'].join('+')
}

export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024
const SECRET_PATTERNS = [
  ['postgres_url_with_password', /postgres(?:ql)?:\/\/[^\s:@/]+:[^\s@/]{3,}@[^\s]+/gi],
  ['private_key_block', /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g],
  ['age_secret_key', /AGE-SECRET-KEY-[A-Z0-9]{20,}/g],
  ['supabase_pat', /\bsbp_[A-Za-z0-9]{20,}\b/g],
  ['github_token', /\b(?:ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]{20,}\b/g],
  ['jwt', /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g],
  ['bearer_token', /\bBearer\s+[A-Za-z0-9._~+/-]{24,}=*/g],
]

/** Redacts secret-shaped strings; returns the text and a count per kind (never the matched value). */
export function redact(text) {
  const found = {}
  let out = String(text ?? '')
  for (const [kind, re] of SECRET_PATTERNS) {
    out = out.replace(re, () => { found[kind] = (found[kind] ?? 0) + 1; return `[REDACTED:${kind}]` })
  }
  return { text: out, found }
}

export const sanitizeFilename = (name) => String(name ?? 'file').normalize('NFKD').replace(/\.{2,}/g, '_').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^\.+/, '').slice(0, 120) || 'file'
export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex')

/** Counts from Jira (source of truth) vs counts of what was archived. Any difference = FAIL. */
export function reconcile({ jira, archived }) {
  const rows = []
  for (const k of ['issues', 'comments', 'attachments', 'links', 'changelog_entries']) {
    const j = jira[k], a = archived[k]
    rows.push({ metric: k, jira: j, archived: a, result: j === a ? 'PASS' : 'FAIL' })
  }
  // Attachments that were listed but not stored are explicit exclusions, not silent loss.
  rows.push({ metric: 'attachment_bytes_stored', jira: jira.attachments - (archived.attachments_excluded ?? 0), archived: archived.attachments_stored ?? 0, result: jira.attachments - (archived.attachments_excluded ?? 0) === (archived.attachments_stored ?? 0) ? 'PASS' : 'FAIL' })
  return { rows, ok: rows.every((r) => r.result === 'PASS') }
}

export function buildManifest(files) {
  return { schema: 1, files: files.map((f) => ({ path: f.path, bytes: f.bytes, sha256: f.sha256 })).sort((a, b) => a.path.localeCompare(b.path)) }
}

function jiraClient({ site, email, token, fetchImpl = fetch }) {
  const auth = `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`
  const base = `https://${site}`
  return {
    async json(path) {
      const r = await fetchImpl(`${base}${path}`, { headers: { Authorization: auth, Accept: 'application/json' } }).catch(() => { throw new Error('jira_unreachable') })
      if (r.status !== 200) throw new Error(`jira_${r.status}`)
      return r.json()
    },
    async bytes(url) {
      const r = await fetchImpl(url, { headers: { Authorization: auth }, redirect: 'follow' }).catch(() => { throw new Error('jira_unreachable') })
      if (r.status !== 200) throw new Error(`jira_attachment_${r.status}`)
      return Buffer.from(await r.arrayBuffer())
    },
  }
}

async function paged(jira, path, key, size = 100) {
  const out = []
  for (let start = 0; ; start += size) {
    const sep = path.includes('?') ? '&' : '?'
    const page = await jira.json(`${path}${sep}startAt=${start}&maxResults=${size}`)
    const items = page[key] ?? []
    out.push(...items)
    if (start + items.length >= (page.total ?? 0) || items.length === 0) return { items: out, total: page.total ?? out.length }
  }
}

export async function exportProject({ jira, project }) {
  const files = []
  const exclusions = []
  const redactions = {}
  const add = (path, data) => { const buf = Buffer.isBuffer(data) ? data : Buffer.from(data); files.push({ path, buf, bytes: buf.length, sha256: sha256(buf) }) }
  const addJson = (path, value) => {
    const r = redact(JSON.stringify(value, null, 2))
    for (const [k, n] of Object.entries(r.found)) redactions[k] = (redactions[k] ?? 0) + n
    add(path, r.text + '\n')
  }
  // issue keys (new enhanced-search endpoint, token-paged)
  const keys = []
  for (let token = '';;) {
    const page = await jira.json(`/rest/api/3/search/jql?jql=${encodeURIComponent(`project = ${project} ORDER BY key ASC`)}&fields=key&maxResults=100${token ? `&nextPageToken=${encodeURIComponent(token)}` : ''}`)
    keys.push(...(page.issues ?? []).map((i) => i.key))
    if (page.isLast || !page.nextPageToken) break
    token = page.nextPageToken
  }
  const totals = { issues: 0, comments: 0, attachments: 0, links: 0, changelog_entries: 0 }
  const jiraTotals = { issues: keys.length, comments: 0, attachments: 0, links: 0, changelog_entries: 0 }
  const archived = { ...totals, attachments_stored: 0, attachments_excluded: 0 }
  const index = []
  for (const key of keys) {
    const issue = await jira.json(`/rest/api/3/issue/${key}?fields=*all&expand=names,renderedFields`)
    const comments = await paged(jira, `/rest/api/3/issue/${key}/comment`, 'comments')
    const changelog = await paged(jira, `/rest/api/3/issue/${key}/changelog`, 'values')
    const atts = issue.fields.attachment ?? []
    const links = issue.fields.issuelinks ?? []
    jiraTotals.comments += comments.total; jiraTotals.attachments += atts.length; jiraTotals.links += links.length; jiraTotals.changelog_entries += changelog.total
    addJson(`jira/${project}/issues/${key}/issue.json`, issue)
    addJson(`jira/${project}/issues/${key}/comments.json`, comments.items)
    addJson(`jira/${project}/issues/${key}/changelog.json`, changelog.items)
    archived.issues += 1; archived.comments += comments.items.length; archived.links += links.length; archived.changelog_entries += changelog.items.length
    archived.attachments += atts.length
    const attMeta = []
    for (const a of atts) {
      const name = `${a.id}-${sanitizeFilename(a.filename)}`
      const meta = { id: a.id, filename: a.filename, size: a.size, mimeType: a.mimeType, created: a.created, author: a.author?.displayName, stored: false }
      if (a.size > MAX_ATTACHMENT_BYTES) { exclusions.push({ key, attachment: a.id, reason: 'too_large', size: a.size }); archived.attachments_excluded += 1 }
      else {
        try {
          const buf = await jira.bytes(a.content)
          if (/^text\/|json|xml|csv/.test(a.mimeType ?? '')) {
            const r = redact(buf.toString('utf8'))
            if (Object.keys(r.found).length) { for (const [k, n] of Object.entries(r.found)) redactions[k] = (redactions[k] ?? 0) + n; add(`jira/${project}/issues/${key}/attachments/${name}`, r.text); meta.redacted = true }
            else add(`jira/${project}/issues/${key}/attachments/${name}`, buf)
          } else add(`jira/${project}/issues/${key}/attachments/${name}`, buf)
          meta.stored = true; meta.sha256 = sha256(buf); archived.attachments_stored += 1
        } catch (e) { exclusions.push({ key, attachment: a.id, reason: String(e.message).slice(0, 40) }); archived.attachments_excluded += 1 }
      }
      attMeta.push(meta)
    }
    addJson(`jira/${project}/issues/${key}/attachments.json`, attMeta)
    index.push({ key, id: issue.id, type: issue.fields.issuetype?.name, status: issue.fields.status?.name, summary: issue.fields.summary, parent: issue.fields.parent?.key ?? null,
      created: issue.fields.created, updated: issue.fields.updated, comments: comments.total, attachments: atts.length, links: links.map((l) => ({ type: l.type?.name, out: l.outwardIssue?.key ?? null, in: l.inwardIssue?.key ?? null })) })
  }
  addJson(`jira/${project}/index.json`, index)
  const rec = reconcile({ jira: jiraTotals, archived })
  add(`jira/${project}/RECONCILIATION.md`, `# Jira ${project} reconciliation\n\n| metric | jira | archived | result |\n|---|---|---|---|\n${rec.rows.map((r) => `| ${r.metric} | ${r.jira} | ${r.archived} | ${r.result} |`).join('\n')}\n\nOverall: **${rec.ok ? 'PASS' : 'FAIL'}**\n`)
  add(`jira/${project}/EXCLUSIONS.md`, `# Exclusions and redactions\n\nAttachments not stored: ${exclusions.length}\n\n${exclusions.map((e) => `- ${e.key} attachment ${e.attachment}: ${e.reason}`).join('\n') || '- none'}\n\nRedacted secret-shaped strings (counts only): ${JSON.stringify(redactions)}\n\nThe original Jira project is NOT deleted and stays the source of truth until cutover.\n`)
  add(`jira/${project}/MANIFEST.json`, JSON.stringify(buildManifest(files), null, 2) + '\n')
  return { files, reconciliation: rec, exclusions, redactions }
}

export async function commitFiles({ token, repo, files, message }) {
  const base = `/repos/${repo}`
  let ref = await gh(`${base}/git/ref/heads/main`, { token })
  if (ref.status !== 200) { // empty repository: bootstrap with a README through the Contents API
    const boot = await gh(`${base}/contents/README.md`, { token, method: 'PUT', body: { message: 'Initialize private governance archive', content: Buffer.from('# Private governance archive (#535)\nJira DPG archive and governance records. Private. No secrets.\n').toString('base64'), branch: 'main' } })
    if (![200, 201].includes(boot.status)) throw new Error(`bootstrap_${boot.status}`)
    ref = await gh(`${base}/git/ref/heads/main`, { token })
  }
  const parent = ref.json.object.sha
  const parentCommit = await gh(`${base}/git/commits/${parent}`, { token })
  const tree = []
  for (const f of files) {
    const b = await gh(`${base}/git/blobs`, { token, method: 'POST', body: { content: f.buf.toString('base64'), encoding: 'base64' } })
    if (b.status !== 201) throw new Error(`blob_${b.status}`)
    tree.push({ path: f.path, mode: '100644', type: 'blob', sha: b.json.sha })
  }
  const t = await gh(`${base}/git/trees`, { token, method: 'POST', body: { base_tree: parentCommit.json.tree.sha, tree } })
  if (t.status !== 201) throw new Error(`tree_${t.status}`)
  if (t.json.sha === parentCommit.json.tree.sha) return { changed: false, sha: parent }
  const c = await gh(`${base}/git/commits`, { token, method: 'POST', body: { message, tree: t.json.sha, parents: [parent] } })
  if (c.status !== 201) throw new Error(`commit_${c.status}`)
  const u = await gh(`${base}/git/refs/heads/main`, { token, method: 'PATCH', body: { sha: c.json.sha } })
  if (u.status !== 200) throw new Error(`ref_${u.status}`)
  return { changed: true, sha: c.json.sha }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const env = process.env
  const say = (l) => { console.log(l); if (env.GITHUB_STEP_SUMMARY) import('node:fs').then((fs) => fs.appendFileSync(env.GITHUB_STEP_SUMMARY, `${l}\n`)) }
  const missing = ['JIRA_SITE', 'JIRA_EMAIL', 'JIRA_API_TOKEN'].filter((k) => !env[k])
  if (missing.length) { say(`JIRA_EXPORT status=FAIL reason=missing_secrets names=${missing.join(',')} (Owner: add them to environment agent-orchestration)`); process.exit(1) }
  const repo = env.ARCHIVE_REPO || 'tranhuunguyenhuy-hue/dongphugia-governance-archive'
  const project = /^[A-Z][A-Z0-9]{1,9}$/.test(env.JIRA_PROJECT || '') ? env.JIRA_PROJECT : 'DPG'
  try {
    const site = normalizeSite(env.JIRA_SITE)
    if (!site) { say(`JIRA_EXPORT status=FAIL reason=jira_site_invalid shape=${siteShape(env.JIRA_SITE)} (expected a host such as example.atlassian.net)`); process.exit(1) }
    const jira = jiraClient({ site, email: String(env.JIRA_EMAIL).trim(), token: String(env.JIRA_API_TOKEN).trim() }) // a pasted secret often carries a trailing newline
    const result = await exportProject({ jira, project })
    say(`JIRA_EXPORT files=${result.files.length} reconciliation=${result.reconciliation.ok ? 'PASS' : 'FAIL'} exclusions=${result.exclusions.length} redactions=${JSON.stringify(result.redactions)}`)
    for (const r of result.reconciliation.rows) say(`JIRA_EXPORT metric=${r.metric} jira=${r.jira} archived=${r.archived} ${r.result}`)
    if (env.MODE === 'write') {
      const { token } = await installationToken({ appId: env.CLAUDE_AGENT_APP_ID, privateKey: env.CLAUDE_AGENT_APP_KEY, owner: repo.split('/')[0], repo: repo.split('/')[1] })
      console.log(`::add-mask::${token}`)
      const c = await commitFiles({ token, repo, files: result.files, message: `Jira ${project} archive export (${result.files.length} files, reconciliation ${result.reconciliation.ok ? 'PASS' : 'FAIL'})` })
      say(`JIRA_EXPORT write changed=${c.changed} commit=${c.sha.slice(0, 8)}`)
    } else say('JIRA_EXPORT mode=dry-run (nothing written)')
    process.exit(result.reconciliation.ok ? 0 : 1)
  } catch (e) { say(`JIRA_EXPORT status=FAIL reason=${String(e.message).replace(/[A-Za-z0-9_-]{30,}/g, '[redacted]').slice(0, 60)}`); process.exit(1) }
}
