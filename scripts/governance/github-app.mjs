// D09: GitHub App auth helpers (RS256 JWT -> installation token). No dependency, no logging of secrets.
import { createSign } from 'node:crypto';

const b64url = (b) => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

export function appJwt(appId, privateKeyPem, nowSec = Math.floor(Date.now() / 1000)) {
  if (!/^\d+$/.test(String(appId))) throw new Error('app_id_invalid');
  if (!/-----BEGIN (RSA )?PRIVATE KEY-----/.test(privateKeyPem || '')) throw new Error('private_key_shape');
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify({ iat: nowSec - 60, exp: nowSec + 540, iss: String(appId) }));
  const sig = createSign('RSA-SHA256').update(`${head}.${body}`).sign(privateKeyPem);
  return `${head}.${body}.${b64url(sig)}`;
}

export async function gh(path, { token, scheme = 'Bearer', method = 'GET', body, fetchImpl = fetch } = {}) {
  const res = await fetchImpl(`https://api.github.com${path}`, {
    method,
    headers: { Authorization: `${scheme} ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'dpg-agent-probe' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  return { status: res.status, json };
}

/** Exchange the App JWT for a token on the installation that covers owner/repo. */
export async function installationToken({ appId, privateKey, owner, repo, fetchImpl }) {
  const jwt = appJwt(appId, privateKey);
  const app = await gh('/app', { token: jwt, fetchImpl });
  if (app.status !== 200) throw new Error(`app_lookup_${app.status}`);
  const inst = await gh(`/repos/${owner}/${repo}/installation`, { token: jwt, fetchImpl });
  if (inst.status !== 200) throw new Error(`installation_lookup_${inst.status}`);
  const tok = await gh(`/app/installations/${inst.json.id}/access_tokens`, { token: jwt, method: 'POST', fetchImpl });
  if (tok.status !== 201) throw new Error(`token_${tok.status}`);
  return { app: app.json, installation: inst.json, token: tok.json.token, tokenPermissions: tok.json.permissions };
}
