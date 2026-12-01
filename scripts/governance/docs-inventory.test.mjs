import { describe, it, expect } from 'vitest'
import { guess, inventory, summarize, summarizeBranches } from './docs-inventory.mjs'

describe('design docs inventory', () => {
  it('guesses a class from the path without reading product content', () => {
    expect(guess('archive/old.md', 'x'.repeat(50))).toBe('archive-candidate')
    expect(guess('README.md', 'x'.repeat(50))).toBe('entrypoint')
    expect(guess('foundations/tokens.md', 'x'.repeat(50))).toBe('normative-candidate')
    expect(guess('reviews/r1.md', 'x'.repeat(50))).toBe('evidence-candidate')
    expect(guess('notes/a.md', '')).toBe('empty-or-stub')
    expect(guess('notes/b.md', 'x'.repeat(60))).toBe('unclassified')
  })
  it('records hash, heading, links and stale markers and summarizes counts only', () => {
    const texts = { 'a.md': '# A\n[x](b.md) [y](gone.md)\nJira-first', 'b.md': '# B\ntext text text text text text text text text' }
    const items = inventory({ files: Object.keys(texts), read: (f) => texts[f], exists: (p) => p === 'b.md', lastCommit: () => '2026-11-30 abc' })
    expect(items[0]).toMatchObject({ path: 'a.md', heading: '# A', broken_links: ['gone.md'], stale_markers: ['Jira-first'] })
    expect(items[0].sha256).toHaveLength(64)
    const s = summarize(items)
    expect(s).toMatchObject({ files: 2, with_stale_markers: 1, with_broken_links: 1 })
    expect(JSON.stringify(s)).not.toContain('Jira-first')
  })
})

describe('branch-wide Markdown summary', () => {
  it('reports counts only, never branch or file names', () => {
    const s = summarizeBranches([
      { branch: 'main', files: [{ path: 'README.md', bytes: 1 }] },
      { branch: 'feature/secret-name', files: [{ path: 'README.md', bytes: 2 }, { path: 'specs/a.md', bytes: 3 }] },
      { branch: 'empty', files: [] },
    ])
    expect(s).toEqual({ branches: 3, branches_with_markdown: 2, markdown_paths_total: 3, distinct_markdown_paths: 2, largest_branch_markdown: 2 })
    expect(JSON.stringify(s)).not.toMatch(/secret-name|specs/)
  })
})

