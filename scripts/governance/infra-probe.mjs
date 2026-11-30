// D09 infra probe (#535): which credentials exist for the agents, and what each can actually do. Prints only names, status codes,
// counts and booleans. Never prints a secret value, a response body or a raw error. Read-only except where noted (nothing is written).
import { installationToken, gh } from './github-app.mjs';

const OWNER = 'tranhuunguyenhuy-hue';
const REPO = 'dongphugia-web';
const CF_ACCOUNT = 'd54f3402b9d112ab64d6135e0e3f1fb1';
const SB_REFS = { production: 'bonxyxluzlxfkdetryoo', test: 'uybumsnyqpwcidjxmfsv' };

export function classify(name, value) {
  const n = name.toUpperCase();
  if (/^(GITHUB_TOKEN|ACTIONS_)/.test(n)) return null;
  if (/_APP_(ID|KEY)$/.test(n)) return 'github_app';
  if (/^postgres(ql)?:\/\//.test(value || '')) return 'database_url';
  if (/^sbp_/.test(value || '') || (/SUPABASE/.test(n) && /TOKEN|PAT|ACCESS/.test(n))) return 'supabase_pat';
  if (/CLOUDFLARE|(^|_)CF_/.test(n) && /TOKEN/.test(n)) return 'cloudflare_token';
  if (/BUNNY/.test(n)) return 'bunny';
  return 'other';
}

export const agentOf = (name) => (/CLAUDE/i.test(name) ? 'claude' : /CODEX/i.test(name) ? 'codex' : 'shared');
export const envOf = (name) => (/PROD/i.test(name) ? 'production' : /TEST|STAG/i.test(name) ? 'test' : 'unspecified');

const status = async (url, headers) => {
  try { const r = await fetch(url, { headers }); return r.status; } catch { return 'net_error'; }
};

async function probeCloudflare(token) {
  const h = { Authorization: `Bearer ${token}` };
  const base = 'https://api.cloudflare.com/client/v4';
  let verify = await status(`${base}/user/tokens/verify`, h);
  let kind = 'user';
  if (verify !== 200) { verify = await status(`${base}/accounts/${CF_ACCOUNT}/tokens/verify`, h); kind = 'account'; }
  const s = async (p) => status(`${base}${p}`, h);
  return {
    verify, kind,
    workers: await s(`/accounts/${CF_ACCOUNT}/workers/scripts`),
    hyperdrive: await s(`/accounts/${CF_ACCOUNT}/hyperdrive/configs`),
    r2: await s(`/accounts/${CF_ACCOUNT}/r2/buckets`),
    access_apps: await s(`/accounts/${CF_ACCOUNT}/access/apps`),
    zone_dns: await (async () => {
      try {
        const r = await fetch(`${base}/zones?name=dongphugia.vn`, { headers: h });
        if (r.status !== 200) return r.status;
        const id = (await r.json()).result?.[0]?.id;
        return id ? await s(`/zones/${id}/dns_records?per_page=1`) : 'no_zone';
      } catch { return 'net_error'; }
    })(),
    // negative: should be refused for a least-privilege token
    neg_billing: await s(`/accounts/${CF_ACCOUNT}/billing/profile`),
    neg_members: await s(`/accounts/${CF_ACCOUNT}/members`),
  };
}

async function probeSupabase(token) {
  const h = { Authorization: `Bearer ${token}` };
  const out = { projects: 'n/a' };
  try {
    const r = await fetch('https://api.supabase.com/v1/projects', { headers: h });
    out.projects = r.status;
    if (r.status === 200) {
      const refs = (await r.json()).map((p) => p.id || p.ref);
      out.sees_production = refs.includes(SB_REFS.production);
      out.sees_test = refs.includes(SB_REFS.test);
      out.project_count = refs.length;
    }
  } catch { out.projects = 'net_error'; }
  for (const [env, ref] of Object.entries(SB_REFS)) {
    out[`${env}_functions`] = await status(`https://api.supabase.com/v1/projects/${ref}/functions`, h);
  }
  return out;
}

async function probeDatabase(url) {
  const { default: pg } = await import('pg');
  const client = new pg.Client({ connectionString: url, statement_timeout: 10000, connectionTimeoutMillis: 10000, ssl: { rejectUnauthorized: false } });
  try {
    await client.connect();
    await client.query('set default_transaction_read_only = on');
    const r = await client.query(`select current_user as u, current_database() as d,
      (select rolsuper from pg_roles where rolname = current_user) as su,
      (select rolcreaterole from pg_roles where rolname = current_user) as cr,
      (select rolbypassrls from pg_roles where rolname = current_user) as br,
      (select value from pg_settings where name='server_version_num') as v`);
    const row = r.rows[0];
    return { connect: 'ok', role: row.u, superuser: row.su, createrole: row.cr, bypassrls: row.br, pg: row.v };
  } catch (e) {
    return { connect: 'fail', code: e.code || 'error' };
  } finally {
    await client.end().catch(() => {});
  }
}

// Safe WRITE probes (opt-in). Cloudflare: upload then delete one empty, route-less Worker script with a throwaway name (needs only
// Workers Scripts:Edit, free, never reachable from a domain). Supabase: TEST project only, a TEMPORARY table that exists for one
// statement batch. Production is never written.
export async function writeProbeCloudflare(token, fetchImpl = fetch) {
  const name = `dpg-probe-${Date.now()}`
  const url = `https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT}/workers/scripts/${name}`
  const out = { worker_create: 'n/a', worker_delete: 'n/a' }
  try {
    const form = new FormData()
    form.append('metadata', new Blob([JSON.stringify({ main_module: 'w.js', compatibility_date: '2025-01-01' })], { type: 'application/json' }))
    form.append('w.js', new Blob(["export default { fetch() { return new Response('probe') } }"], { type: 'application/javascript+module' }), 'w.js')
    const c = await fetchImpl(url, { method: 'PUT', headers: { Authorization: `Bearer ${token}` }, body: form })
    out.worker_create = c.status
    if (c.status === 200) { const d = await fetchImpl(url, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }); out.worker_delete = d.status }
  } catch { out.worker_create = 'net_error' }
  return out
}

export async function writeProbeSupabase(token, fetchImpl = fetch) {
  const ref = SB_REFS.test // hard-coded: Production is never an argument
  const q = async (query) => {
    try {
      const r = await fetchImpl(`https://api.supabase.com/v1/projects/${ref}/database/query`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ query }) })
      return r.status
    } catch { return 'net_error' }
  }
  return {
    test_select: await q('select current_user, current_database()'),
    test_temp_table_write: await q('create temporary table dpg_probe_tmp(i int); insert into dpg_probe_tmp values (1); drop table dpg_probe_tmp;'),
  }
}

async function probeBunny(name, key) {
  // Account API key: list storage zones (read-only). Storage zone passwords can't be probed without a zone name, so they are UNKNOWN.
  const s = await status('https://api.bunny.net/storagezone', { AccessKey: key });
  return { account_api: s };
}

export async function listEnvSecretNames(token) {
  const envs = await gh(`/repos/${OWNER}/${REPO}/environments`, { token });
  const out = {};
  const protection = {};
  for (const e of envs.json?.environments || []) {
    const s = await gh(`/repos/${OWNER}/${REPO}/environments/${encodeURIComponent(e.name)}/secrets?per_page=100`, { token });
    out[e.name] = s.status === 200 ? s.json.secrets.map((x) => x.name) : `status_${s.status}`;
    protection[e.name] = {
      reviewers: (e.protection_rules || []).filter((r) => r.type === 'required_reviewers').flatMap((r) => (r.reviewers || []).map((x) => x.reviewer?.login || x.reviewer?.slug || x.type)),
      wait_timer: (e.protection_rules || []).find((r) => r.type === 'wait_timer')?.wait_timer || 0,
      branch_policy: e.deployment_branch_policy ? (e.deployment_branch_policy.protected_branches ? 'protected' : 'custom') : 'all',
      admin_bypass: e.can_admins_bypass,
    };
  }
  out.__protection = protection;
  const repoSecrets = await gh(`/repos/${OWNER}/${REPO}/actions/secrets?per_page=100`, { token });
  out['(repository)'] = repoSecrets.status === 200 ? repoSecrets.json.secrets.map((x) => x.name) : `status_${repoSecrets.status}`;
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const secrets = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(CLAUDE|CODEX)_(AGENT_APP_(ID|KEY)|CLOUDFLARE_API_TOKEN|SUPABASE_ACCESS_TOKEN)$/.test(k) && process.env[k]));
  const lines = [];
  const say = (l) => { lines.push(l); console.log(l); };
  const doDb = process.env.PROBE_DATABASE === 'true';
  const doWrites = process.env.PROBE_WRITES === 'true';

  say('## D09 infra probe');
  // 1. Secret inventory via the Claude App (names only).
  try {
    const { token } = await installationToken({ appId: secrets.CLAUDE_AGENT_APP_ID, privateKey: secrets.CLAUDE_AGENT_APP_KEY, owner: OWNER, repo: REPO });
    const inv = await listEnvSecretNames(token);
    await gh('/installation/token', { token, method: 'DELETE' });
    say('### Secret names per environment (via dongphugia-claude-agent)');
    const prot = inv.__protection || {};
    delete inv.__protection;
    for (const [env, names] of Object.entries(inv)) say(`- \`${env}\`: ${Array.isArray(names) ? names.join(', ') || '(none)' : names}${prot[env] ? ` · protection ${JSON.stringify(prot[env])}` : ''}`);
  } catch (e) { say(`- inventory FAIL: ${String(e.message).slice(0, 60)}`); }

  // 2. Probe every credential visible to this job (environment agent-orchestration + repository secrets).
  say('### Credentials visible to this job');
  say('| secret | type | agent | env | result |');
  say('|---|---|---|---|---|');
  for (const [name, value] of Object.entries(secrets).sort()) {
    const type = classify(name, value);
    if (!type) continue;
    let result = '-';
    if (type === 'cloudflare_token') result = JSON.stringify({ ...(await probeCloudflare(value)), ...(doWrites ? await writeProbeCloudflare(value) : { writes: 'skipped' }) });
    else if (type === 'supabase_pat') result = JSON.stringify({ ...(await probeSupabase(value)), ...(doWrites ? await writeProbeSupabase(value) : { writes: 'skipped' }) });
    else if (type === 'database_url') result = doDb ? JSON.stringify(await probeDatabase(value)) : 'skipped (PROBE_DATABASE=false)';
    else if (type === 'bunny') result = JSON.stringify(await probeBunny(name, value));
    else if (type === 'github_app') result = 'see identity probe';
    say(`| ${name} | ${type} | ${agentOf(name)} | ${envOf(name)} | ${result.replace(/\|/g, '/')} |`);
  }
  if (process.env.GITHUB_STEP_SUMMARY) (await import('node:fs')).appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
}
