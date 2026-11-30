// D09 (#535): proves, per agent App, what it can actually do on each of the three project repositories. Names, status codes and counts only.
// design = READ ONLY (Project 04.1 stays on hold; nothing is ever written there). archive = one audit record is written. web = read.
import { createHash } from 'node:crypto'
import { installationToken, gh } from './github-app.mjs'

const OWNER = 'tranhuunguyenhuy-hue'
export const REPOS = Object.freeze({ web: 'dongphugia-web', design: 'dongphugia-design', archive: 'dongphugia-governance-archive' })

/** Pure: turn raw statuses into PASS/FAIL/UNKNOWN rows. `expectWrite` is true only for the archive. */
export function evaluate({ agent, results }) {
  const rows = []
  const add = (repo, check, pass, detail = '') => rows.push({ agent, repo, check, result: pass === null ? 'UNKNOWN' : pass ? 'PASS' : 'FAIL', detail })
  for (const [key, r] of Object.entries(results.repos)) {
    add(key, 'repo_metadata', r.meta === 200, `http ${r.meta}${r.private === undefined ? '' : r.private ? ' private' : ' public'}`)
    add(key, 'list_branches', r.branches === 200, `http ${r.branches}, ${r.branch_count ?? 0} branches`)
    add(key, 'read_contents', r.contents === 200, `http ${r.contents}, ${r.root_entries ?? 0} root entries`)
    if (key === 'archive') add(key, 'write_record', r.write === 201 || r.write === 200, `http ${r.write}`)
    else add(key, 'write_not_attempted', true, key === 'design' ? 'read-only by policy (Project 04.1 HOLD)' : 'covered by identity probe')
    add(key, 'is_private_expected', key === 'web' ? r.private === false : r.private === true, `private=${r.private}`)
  }
  add('account', 'user_endpoint_denied', results.neg_user === 403 || results.neg_user === 401, `http ${results.neg_user}`)
  add('account', 'create_repo_denied', [403, 401, 404].includes(results.neg_create_repo), `http ${results.neg_create_repo}`)
  return rows
}

async function probeAgent(agent, appId, key) {
  const results = { repos: {} }
  const { app, token } = await installationToken({ appId, privateKey: key, owner: OWNER, repo: REPOS.web })
  for (const [k, name] of Object.entries(REPOS)) {
    const base = `/repos/${OWNER}/${name}`
    const meta = await gh(base, { token })
    const br = await gh(`${base}/branches?per_page=100`, { token })
    const ct = await gh(`${base}/contents`, { token })
    results.repos[k] = { meta: meta.status, private: meta.json?.private, branches: br.status, branch_count: Array.isArray(br.json) ? br.json.length : 0, contents: ct.status, root_entries: Array.isArray(ct.json) ? ct.json.length : 0 }
  }
  // The only write: one audit record in the PRIVATE archive repository.
  const record = JSON.stringify({ schema: 1, kind: 'agent-repo-access-probe', agent, app: app.slug, run: process.env.GITHUB_RUN_ID ?? 'local', at: new Date().toISOString(), repos: results.repos }, null, 2) + '\n'
  const path = `governance/access-probes/${agent}-${process.env.GITHUB_RUN_ID ?? 'local'}.json`
  const w = await gh(`/repos/${OWNER}/${REPOS.archive}/contents/${path}`, { token, method: 'PUT', body: { message: `Access probe record (${agent})`, content: Buffer.from(record).toString('base64'), branch: 'main' } })
  results.repos.archive.write = w.status
  results.neg_user = (await gh('/user', { token })).status
  results.neg_create_repo = (await gh('/user/repos', { token, method: 'POST', body: { name: 'dpg-should-not-exist' } })).status
  await gh('/installation/token', { token, method: 'DELETE' })
  return { rows: evaluate({ agent, results }), digest: createHash('sha256').update(record).digest('hex').slice(0, 12) }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const env = process.env
  const all = []
  for (const [agent, id, key] of [['claude', env.CLAUDE_AGENT_APP_ID, env.CLAUDE_AGENT_APP_KEY], ['codex', env.CODEX_AGENT_APP_ID, env.CODEX_AGENT_APP_KEY]]) {
    try { all.push(...(await probeAgent(agent, id, key)).rows) }
    catch (e) { all.push({ agent, repo: '-', check: 'auth', result: 'FAIL', detail: String(e.message).replace(/[A-Za-z0-9_-]{30,}/g, '[redacted]').slice(0, 50) }) }
  }
  const lines = ['| agent | repo | check | result | detail |', '|---|---|---|---|---|', ...all.map((r) => `| ${r.agent} | ${r.repo} | ${r.check} | ${r.result} | ${r.detail} |`)]
  console.log(lines.join('\n'))
  if (env.GITHUB_STEP_SUMMARY) (await import('node:fs')).appendFileSync(env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n')
  process.exit(all.some((r) => r.result === 'FAIL') ? 1 : 0)
}
