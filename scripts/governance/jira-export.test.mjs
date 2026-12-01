import { describe, it, expect } from 'vitest'
import { buildManifest, exportProject, normalizeSite, reconcile, redact, sanitizeFilename, sha256, siteShape } from './jira-export.mjs'

describe('D06 Jira export helpers', () => {
  it('redacts secret-shaped strings and reports counts only', () => {
    const r = redact('db postgresql://u:pa55word@host:5432/postgres key AGE-SECRET-KEY-1ABCDEFGHIJKLMNOPQRSTUVWXYZ0123 token sbp_abcdefghijklmnopqrstuvwx ok')
    expect(r.text).not.toMatch(/pa55word|AGE-SECRET|sbp_abc/)
    expect(r.text).toContain('[REDACTED:postgres_url_with_password]')
    expect(r.found).toMatchObject({ postgres_url_with_password: 1, age_secret_key: 1, supabase_pat: 1 })
    expect(redact('nothing secret here, commit abcdef1234').found).toEqual({})
  })
  it('sanitizes attachment names', () => {
    const n = sanitizeFilename('../../etc/pass wd?.zip')
    expect(n).not.toMatch(/[/\\]|\.\./)
    expect(n.endsWith('.zip')).toBe(true)
    expect(sanitizeFilename('')).toBe('file')
  })
  it('reconciliation fails on any count difference and treats exclusions explicitly', () => {
    const jira = { issues: 2, comments: 5, attachments: 3, links: 1, changelog_entries: 7 }
    const ok = reconcile({ jira, archived: { ...jira, attachments_stored: 2, attachments_excluded: 1 } })
    expect(ok.ok).toBe(true)
    expect(reconcile({ jira, archived: { ...jira, comments: 4, attachments_stored: 3, attachments_excluded: 0 } }).ok).toBe(false)
    expect(reconcile({ jira, archived: { ...jira, attachments_stored: 1, attachments_excluded: 1 } }).ok).toBe(false)
  })
  it('manifest lists path, size and sha256 sorted', () => {
    const m = buildManifest([{ path: 'b', bytes: 1, sha256: 'x' }, { path: 'a', bytes: 2, sha256: 'y' }])
    expect(m.files.map((f) => f.path)).toEqual(['a', 'b'])
  })
})

describe('D06 export against a fake Jira (no network)', () => {
  const att = Buffer.from('hello attachment')
  const fake = {
    async json(path) {
      if (path.startsWith('/rest/api/3/search/jql')) return { issues: [{ key: 'DPG-1' }, { key: 'DPG-2' }], isLast: true }
      if (path.startsWith('/rest/api/3/issue/DPG-1?')) return { id: '1', key: 'DPG-1', fields: { summary: 's1', status: { name: 'Done' }, issuetype: { name: 'Epic' }, attachment: [{ id: '9', filename: 'a b.txt', size: att.length, mimeType: 'text/plain', content: 'https://x/a', created: 'c', author: { displayName: 'n' } }], issuelinks: [{ type: { name: 'Blocks' }, outwardIssue: { key: 'DPG-2' } }], created: 'c', updated: 'u' } }
      if (path.startsWith('/rest/api/3/issue/DPG-2?')) return { id: '2', key: 'DPG-2', fields: { summary: 's2 postgresql://u:secretpw@h/db', status: { name: 'To Do' }, issuetype: { name: 'Task' }, attachment: [], issuelinks: [], created: 'c', updated: 'u' } }
      if (path.includes('/comment')) return { comments: path.includes('DPG-1') ? [{ id: 'c1' }, { id: 'c2' }] : [], total: path.includes('DPG-1') ? 2 : 0 }
      if (path.includes('/changelog')) return { values: [{ id: 'h1' }], total: 1 }
      throw new Error('unexpected ' + path)
    },
    async bytes() { return att },
  }
  it('archives every issue, comment, link, changelog entry and attachment with a PASS reconciliation and no secrets', async () => {
    const r = await exportProject({ jira: fake, project: 'DPG' })
    expect(r.reconciliation.ok).toBe(true)
    const paths = r.files.map((f) => f.path)
    expect(paths).toContain('jira/DPG/issues/DPG-1/attachments/9-a_b.txt')
    expect(paths).toContain('jira/DPG/MANIFEST.json')
    const all = r.files.map((f) => f.buf.toString('utf8')).join('\n')
    expect(all).not.toContain('secretpw')
    expect(r.redactions.postgres_url_with_password).toBeGreaterThanOrEqual(1) // summary appears in issue.json and index.json
    const manifest = JSON.parse(r.files.find((f) => f.path.endsWith('MANIFEST.json')).buf.toString())
    const one = manifest.files.find((f) => f.path.endsWith('DPG-1/comments.json'))
    expect(one.sha256).toBe(sha256(r.files.find((f) => f.path.endsWith('DPG-1/comments.json')).buf))
  })
  it('an oversized attachment is an explicit exclusion, not silent loss', async () => {
    const big = { ...fake, async json(p) { const v = await fake.json(p); if (p.startsWith('/rest/api/3/issue/DPG-1?')) v.fields.attachment[0].size = 26 * 1024 * 1024; return v } }
    const r = await exportProject({ jira: big, project: 'DPG' })
    expect(r.exclusions).toEqual([{ key: 'DPG-1', attachment: '9', reason: 'too_large', size: 26 * 1024 * 1024 }])
    expect(r.reconciliation.ok).toBe(true)
  })
})

describe('JIRA_SITE normalization (run 46445003976 failed with `fetch failed`)', () => {
  it('accepts a bare host, a URL with protocol or trailing slash, and a URL with a path', () => {
    for (const v of ['example.atlassian.net', 'https://example.atlassian.net', 'https://example.atlassian.net/', ' https://Example.atlassian.net/jira/software/projects/DPG/boards/1 ', 'http://example.atlassian.net:443/x']) expect(normalizeSite(v), v).toBe('example.atlassian.net')
  })
  it('rejects values that are not a host', () => {
    for (const v of ['', 'localhost', 'not a host', 'https://', 'user@example.atlassian.net x']) expect(normalizeSite(v), v).toBeNull()
  })
  it('describes the shape without echoing the value', () => {
    const d = siteShape('https://secret-site.atlassian.net/')
    expect(d).toBe('protocol+no-path+no-whitespace+dotted')
    expect(d).not.toMatch(/secret/)
    expect(siteShape('')).toBe('empty')
  })
})

