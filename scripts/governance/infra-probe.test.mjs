import { describe, it, expect } from 'vitest';
import { classify, agentOf, envOf } from './infra-probe.mjs';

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
