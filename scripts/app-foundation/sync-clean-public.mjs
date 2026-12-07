#!/usr/bin/env node
// Vendors the Clean Public source (tranhuunguyenhuy-hue/dongphugia-public) at one exact commit into apps/public-clean/ and
// records a per-file digest. The vendored tree is a reviewed, pinned release input (like design/v1 inside it): never edited in
// place, only replaced by re-running this script against a newer upstream commit.
// Usage: node scripts/app-foundation/sync-clean-public.mjs <path-to-dongphugia-public-checkout> <40-hex-commit>
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const [source, commit] = process.argv.slice(2)
if (!source || !/^[0-9a-f]{40}$/.test(commit ?? '')) throw new Error('usage: sync-clean-public.mjs <checkout> <40-hex-commit>')
const git = (...args) => execFileSync('git', ['-C', source, ...args], { encoding: 'utf8', maxBuffer: 256 << 20 }).trim()
if (git('rev-parse', `${commit}^{commit}`) !== commit) throw new Error('COMMIT_NOT_FOUND')
// Build inputs only: pages, runtime, data layer, design pin. Tests, docs/evidence, QA tools, SQL provenance and CI stay upstream.
const INCLUDE = [/^src\//, /^scripts\//, /^design\/v1\//, /^public\//]
const EXCLUDE = [/^src\/generated\//]
const files = git('ls-tree', '-r', '--name-only', commit).split('\n').filter(f => INCLUDE.some(r => r.test(f)) && !EXCLUDE.some(r => r.test(f)))
const out = new URL('../../apps/public-clean/', import.meta.url).pathname
rmSync(out, { recursive: true, force: true })
const digests = {}
for (const f of files) {
  const buf = execFileSync('git', ['-C', source, 'cat-file', 'blob', `${commit}:${f}`], { maxBuffer: 256 << 20 })
  mkdirSync(dirname(join(out, f)), { recursive: true })
  writeFileSync(join(out, f), buf)
  digests[f] = createHash('sha256').update(buf).digest('hex')
}
const tree = createHash('sha256').update(Object.entries(digests).map(([f, d]) => `${d}  ${f}\n`).join('')).digest('hex')
writeFileSync(join(out, 'PROVENANCE.json'), JSON.stringify({ source: 'tranhuunguyenhuy-hue/dongphugia-public', commit, treeSha256: tree, fileCount: files.length, files: digests }, null, 1) + '\n')
writeFileSync(join(out, '.gitignore'), 'dist/\nsrc/generated/\n')
writeFileSync(join(out, 'README.md'), `# Clean Public (vendored, pinned)\n\nSource: https://github.com/tranhuunguyenhuy-hue/dongphugia-public at \`${commit}\`. Do not edit in place: change upstream, then re-run \`node scripts/app-foundation/sync-clean-public.mjs <checkout> <commit>\`. \`PROVENANCE.json\` holds the per-file SHA-256 digests; \`apps/public-clean/provenance.test.ts\` fails on any drift. Built by \`scripts/app-foundation/build-clean-public.mts\` into the Combined Worker (assets externalised to the assets binding).\n`)
console.log(JSON.stringify({ commit, files: files.length, treeSha256: tree }))
