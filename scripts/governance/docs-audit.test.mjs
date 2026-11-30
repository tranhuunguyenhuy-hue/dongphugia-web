import { describe, it, expect } from 'vitest'
import { check, links, renderIndex, BANNER, listMarkdown } from './docs-audit.mjs'
import { readFileSync, existsSync } from 'node:fs'

const doc = (cls, action = 'keep') => ({ class: cls, action, note: 'n' })
const run = (files, documents, texts, existing = []) => check({ files, disposition: { documents }, read: (f) => texts[f] ?? '', exists: (p) => existing.includes(p) || files.includes(p) })

describe('docs audit rules', () => {
  it('extracts only relative links', () => {
    expect(links('[a](x.md) [b](https://e.com) [c](../y.md#h) [d](mailto:a@b.c) [e](#only)')).toEqual(['x.md', '../y.md'])
  })
  it('flags files without a disposition and dispositions for missing files', () => {
    expect(run(['a.md'], { 'b.md': doc('readme') }, {})).toEqual(['NO_DISPOSITION a.md', 'DISPOSITION_FOR_MISSING_FILE b.md'])
  })
  it('flags broken relative links and resolves relative to the file', () => {
    expect(run(['docs/a.md', 'docs/b.md'], { 'docs/a.md': doc('readme'), 'docs/b.md': doc('readme') }, { 'docs/a.md': '[ok](b.md) [bad](missing.md)' })).toEqual(['BROKEN_LINK docs/a.md -> missing.md'])
  })
  it('archive evidence needs the banner near the top, current documents must not carry retired operating-model text', () => {
    const d = { 'x.md': doc('archive-evidence', 'archive-banner'), 'y.md': doc('runbook') }
    expect(run(['x.md', 'y.md'], d, { 'x.md': '# t\n\ntext', 'y.md': 'Jira-first process' })).toEqual(['NO_ARCHIVE_BANNER x.md', 'STALE_INSTRUCTION y.md (Jira-first)'])
    expect(run(['x.md'], { 'x.md': d['x.md'] }, { 'x.md': `# t\n\n${BANNER} (kept)\n` })).toEqual([])
    // the same text is fine in historical evidence and in the decision register
    expect(run(['z.md'], { 'z.md': doc('archive-evidence', 'archive-banner') }, { 'z.md': `# t\n${BANNER}\nJira-first` })).toEqual([])
  })
  it('rejects unknown class, action and missing note', () => {
    expect(run(['a.md'], { 'a.md': { class: 'x', action: 'y' } }, {})).toEqual(['BAD_CLASS a.md x', 'BAD_ACTION a.md y', 'NO_NOTE a.md'])
  })
})

describe('repository documentation (#535 acceptance, enforced in CI)', () => {
  const root = process.cwd()
  const files = listMarkdown(root)
  const disposition = JSON.parse(readFileSync('docs/governance/docs-disposition.json', 'utf8'))
  it('every tracked Markdown file is classified, linked correctly and free of stale instructions', () => {
    expect(check({ files, disposition, read: (f) => readFileSync(f, 'utf8'), exists: (p) => existsSync(p) })).toEqual([])
  })
  it('the documentation index is generated from the disposition file', () => {
    expect(readFileSync('docs/README.md', 'utf8')).toBe(renderIndex({ files, disposition }))
  })
  it('CLAUDE.md only imports AGENTS.md and the entry points exist', () => {
    expect(readFileSync('CLAUDE.md', 'utf8').trim()).toBe('@AGENTS.md')
    for (const f of ['AGENTS.md', 'README.md', 'docs/PROJECT.md', 'docs/MASTER_ROADMAP.md', 'docs/governance/GOVERNANCE_V2.md']) expect(existsSync(f)).toBe(true)
  })
})
