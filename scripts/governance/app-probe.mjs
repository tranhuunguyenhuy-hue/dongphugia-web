// D09 identity/permission probe for both agent Apps. Prints only non-secret facts. Exit 1 on any FAIL.
import { installationToken, gh } from './github-app.mjs';

const OWNER = 'tranhuunguyenhuy-hue';
const REPO = 'dongphugia-web';
const EXPECTED_REPOS = ['dongphugia-web', 'dongphugia-design', 'dongphugia-governance-archive'];
const REQUIRED_WRITE = ['contents', 'pull_requests', 'issues', 'actions', 'workflows', 'secrets', 'environments', 'checks', 'deployments'];
const FORBIDDEN = ['members', 'organization_administration'];
// The D09 amendment allows project-scoped administration. It is reported as WARN (residual risk: an agent could weaken branch
// protection), so the Owner sees it on every probe.
const WARN_IF_WRITE = ['administration'];

export function evaluate({ agent, expectedAppId, app, installation, tokenPermissions, repos }) {
  const rows = [];
  const add = (check, pass, detail = '') => rows.push({ agent, check, result: pass === null ? 'UNKNOWN' : pass === 'warn' ? 'WARN' : pass ? 'PASS' : 'FAIL', detail });
  add('app_id', String(app.id) === String(expectedAppId), `slug=${app.slug}`);
  add('owner', app.owner?.login === OWNER, app.owner?.login || '');
  const names = repos.map((r) => r.name).sort();
  const extra = names.filter((n) => !EXPECTED_REPOS.includes(n));
  // 'all' is acceptable only while it covers exactly the approved repos; any future repo would be included automatically.
  add('installation_selection', installation.repository_selection === 'selected' ? true : extra.length === 0 ? 'warn' : false, installation.repository_selection);
  add('no_extra_repos', extra.length === 0, extra.join(',') || 'none');
  for (const r of EXPECTED_REPOS) {
    if (r === REPO) add(`repo:${r}`, names.includes(r));
    else add(`repo:${r}`, names.includes(r) ? true : null, names.includes(r) ? '' : 'not installed or repo missing');
  }
  for (const p of REQUIRED_WRITE) add(`perm:${p}=write`, tokenPermissions[p] === 'write', tokenPermissions[p] || 'none');
  for (const p of FORBIDDEN) add(`perm:${p}=none`, !tokenPermissions[p], tokenPermissions[p] || 'none');
  for (const p of WARN_IF_WRITE) add(`perm:${p}`, tokenPermissions[p] === 'write' ? 'warn' : true, tokenPermissions[p] || 'none');
  return rows;
}

async function probe(agent, appId, key, writeIssue) {
  const { app, installation, token, tokenPermissions } = await installationToken({ appId, privateKey: key, owner: OWNER, repo: REPO });
  const list = await gh('/installation/repositories?per_page=100', { token });
  const rows = evaluate({ agent, expectedAppId: appId, app, installation, tokenPermissions, repos: list.json?.repositories || [] });
  if (writeIssue) {
    const c = await gh(`/repos/${OWNER}/${REPO}/issues/${writeIssue}/comments`, {
      token, method: 'POST',
      body: { body: `D09 identity probe: ${agent} agent App (${app.slug}) can write an attributable comment. Synthetic, run ${process.env.GITHUB_RUN_ID || 'local'}.` },
    });
    rows.push({ agent, check: 'write:issue_comment', result: c.status === 201 && c.json?.user?.type === 'Bot' ? 'PASS' : 'FAIL', detail: `${c.status} ${c.json?.user?.login || ''} ${c.json?.html_url || ''}` });
  }
  // Revoke the short-lived token immediately.
  await gh('/installation/token', { token, method: 'DELETE' });
  return rows;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const writeIssue = /^\d+$/.test(process.env.PROBE_WRITE_ISSUE || '') ? process.env.PROBE_WRITE_ISSUE : '';
  const all = [];
  for (const [agent, id, key] of [
    ['claude', process.env.CLAUDE_AGENT_APP_ID, process.env.CLAUDE_AGENT_APP_KEY],
    ['codex', process.env.CODEX_AGENT_APP_ID, process.env.CODEX_AGENT_APP_KEY],
  ]) {
    try { all.push(...(await probe(agent, id, key, writeIssue))); }
    catch (e) { all.push({ agent, check: 'auth', result: 'FAIL', detail: String(e.message).replace(/[A-Za-z0-9_-]{30,}/g, '[redacted]') }); }
  }
  const lines = ['| agent | check | result | detail |', '|---|---|---|---|', ...all.map((r) => `| ${r.agent} | ${r.check} | ${r.result} | ${r.detail} |`)];
  console.log(lines.join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY) (await import('node:fs')).appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
  process.exit(all.some((r) => r.result === 'FAIL') ? 1 : 0);
}
