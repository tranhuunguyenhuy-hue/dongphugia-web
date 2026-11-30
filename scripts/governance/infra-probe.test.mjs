import { describe, it, expect } from 'vitest';
import { classify, agentOf, envOf, writeProbeCloudflare, writeProbeSupabase } from './infra-probe.mjs';

describe('D09 infra probe classification', () => {
  it('classifies by name and value shape without needing the value elsewhere', () => {
    expect(classify('CLAUDE_AGENT_APP_KEY', 'x')).toBe('github_app');
    expect(classify('CODEX_CLOUDFLARE_PROD_API_TOKEN', 'abc')).toBe('cloudflare_token');
    expect(classify('CLAUDE_SUPABASE_ACCESS_TOKEN', 'sbp_123')).toBe('supabase_pat');
    expect(classify('ANYTHING', 'sbp_123')).toBe('supabase_pat');
    expect(classify('CLAUDE_TEST_DATABASE_URL', 'postgresql://u:p@h/db')).toBe('database_url');
    expect(classify('BUNNY_STORAGE_API_KEY', 'k')).toBe('bunny');
    expect(classify('GITHUB_TOKEN', 'k')).toBeNull();
  });
  it('derives agent and environment from the name', () => {
    expect(agentOf('CODEX_CLOUDFLARE_PROD_API_TOKEN')).toBe('codex');
    expect(agentOf('CLAUDE_X')).toBe('claude');
    expect(agentOf('CLOUDFLARE_API_TOKEN')).toBe('shared');
    expect(envOf('X_PROD_Y')).toBe('production');
    expect(envOf('X_STAGING_Y')).toBe('test');
    expect(envOf('X_Y')).toBe('unspecified');
  });
});

describe('D09 write probes (injected fetch, no network)', () => {
  it('Cloudflare: uploads then deletes the same throwaway Worker script', async () => {
    const calls = []
    const fetchImpl = async (url, init) => { calls.push([init.method, url]); return { status: 200 } }
    expect(await writeProbeCloudflare('t', fetchImpl)).toEqual({ worker_create: 200, worker_delete: 200 })
    expect(calls.map((c) => c[0])).toEqual(['PUT', 'DELETE'])
    expect(calls[0][1]).toBe(calls[1][1])
    expect(calls[0][1]).toMatch(/\/workers\/scripts\/dpg-probe-\d+$/)
  })
  it('Cloudflare: a refused create never calls delete', async () => {
    const calls = []
    const fetchImpl = async (url, init) => { calls.push(init.method); return { status: 403 } }
    expect(await writeProbeCloudflare('t', fetchImpl)).toEqual({ worker_create: 403, worker_delete: 'n/a' })
    expect(calls).toEqual(['PUT'])
  })
  it('Supabase: only ever targets the TEST project and a temporary table', async () => {
    const urls = []; const bodies = []
    const fetchImpl = async (url, init) => { urls.push(url); bodies.push(JSON.parse(init.body).query); return { status: 201 } }
    expect(await writeProbeSupabase('t', fetchImpl)).toEqual({ test_select: 201, test_temp_table_write: 201 })
    for (const u of urls) { expect(u).toContain('uybumsnyqpwcidjxmfsv'); expect(u).not.toContain('bonxyxluzlxfkdetryoo') }
    expect(bodies[1]).toMatch(/create temporary table/)
  })
})

