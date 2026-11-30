import { describe, it, expect } from 'vitest';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import { appJwt } from './github-app.mjs';
import { evaluate } from './app-probe.mjs';

const full = { contents: 'write', pull_requests: 'write', issues: 'write', actions: 'write', workflows: 'write', secrets: 'write', environments: 'write', checks: 'write', deployments: 'write', metadata: 'read' };
const base = (o = {}) => ({ agent: 'claude', expectedAppId: 5987731, app: { id: 5987731, slug: 'dpg-claude-agent', owner: { login: 'tranhuunguyenhuy-hue' } }, installation: { repository_selection: 'selected' }, tokenPermissions: full, repos: [{ name: 'dongphugia-web' }, { name: 'dongphugia-design' }, { name: 'dongphugia-governance-archive' }], ...o });
const res = (rows, check) => rows.find((r) => r.check === check)?.result;

describe('D09 app probe', () => {
  it('JWT is RS256-verifiable and short-lived', () => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const pem = privateKey.export({ type: 'pkcs1', format: 'pem' });
    const jwt = appJwt(5987731, pem, 1_000_000);
    const [h, b, s] = jwt.split('.');
    const ok = createVerify('RSA-SHA256').update(`${h}.${b}`).verify(publicKey, Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64'));
    expect(ok).toBe(true);
    const claims = JSON.parse(Buffer.from(b, 'base64').toString());
    expect(claims).toEqual({ iat: 999_940, exp: 1_000_540, iss: '5987731' });
  });
  it('rejects bad id / key shape without echoing input', () => {
    expect(() => appJwt('x', 'k')).toThrow('app_id_invalid');
    expect(() => appJwt(1, 'not-a-key')).toThrow('private_key_shape');
  });
  it('all PASS for the target configuration', () => {
    expect(evaluate(base()).every((r) => r.result === 'PASS')).toBe(true);
  });
  it('FAIL on wrong app id, all-repos install, extra repo, admin permission, missing write', () => {
    expect(res(evaluate(base({ expectedAppId: 1 })), 'app_id')).toBe('FAIL');
    expect(res(evaluate(base({ installation: { repository_selection: 'all' } })), 'installation_selection')).toBe('WARN');
    expect(res(evaluate(base({ installation: { repository_selection: 'all' }, repos: [...base().repos, { name: 'other' }] })), 'installation_selection')).toBe('FAIL');
    expect(res(evaluate(base({ repos: [...base().repos, { name: 'other' }] })), 'no_extra_repos')).toBe('FAIL');
    expect(res(evaluate(base({ tokenPermissions: { ...full, administration: 'write' } })), 'perm:administration')).toBe('WARN');
    expect(res(evaluate(base({ tokenPermissions: { ...full, members: 'write' } })), 'perm:members=none')).toBe('FAIL');
    expect(res(evaluate(base({ tokenPermissions: { ...full, secrets: 'read' } })), 'perm:secrets=write')).toBe('FAIL');
  });
  it('missing design/archive repo is UNKNOWN, missing web repo is FAIL', () => {
    const rows = evaluate(base({ repos: [{ name: 'dongphugia-web' }] }));
    expect(res(rows, 'repo:dongphugia-design')).toBe('UNKNOWN');
    expect(res(evaluate(base({ repos: [] })), 'repo:dongphugia-web')).toBe('FAIL');
  });
});
