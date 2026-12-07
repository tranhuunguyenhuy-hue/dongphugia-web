#!/usr/bin/env node
// Pin approved Design Lab files into design/v1 (byte-exact copy) and write a provenance manifest.
// Usage: node scripts/sync-design.mjs <path-to-dongphugia-design-checkout>
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const PIN = 'ae28439f3eaecbc46c459b1020e227e27e5566b3'
const HANDOFF = 'ae28439f3eaecbc46c459b1020e227e27e5566b3'
const src = process.argv[2]
if (!src) throw new Error('design checkout path required')
const git = (...a) => execFileSync('git', ['-C', src, ...a], { encoding: 'utf8' }).trim()
git('cat-file', '-e', PIN + '^{commit}')
execFileSync('git', ['-C', src, 'merge-base', '--is-ancestor', PIN, HANDOFF])
// Files are read from the pinned commit (not the working tree).
const INCLUDE = [
  'site/components/cl05-r02/foundations.css', 'site/components/cl05-r02/fonts.css', 'site/components/cl05-r02/fonts/',
  'site/components/selection-compact.css', 'site/components/editorial-signature.css',
  'site/foundations/s3-v1/', 'site/patterns/commerce-shared/', 'site/patterns/public-shell-v1/',
  'site/patterns/shared-product-card/', 'site/patterns/unified-header-uh02-r02/', 'site/patterns/unified-listing-uh02-r02/',
  'site/patterns/home/', 'site/patterns/discovery-editorial/', 'site/patterns/product-detail/', 'site/patterns/brand/', 'site/patterns/articles/',
]
const out = new URL('../design/v1/', import.meta.url).pathname
rmSync(out, { recursive: true, force: true })
const files = git('ls-tree', '-r', '--name-only', PIN, '--', ...INCLUDE).split('\n').filter(Boolean)
const manifest = { source: 'tranhuunguyenhuy-hue/dongphugia-design', commit: PIN, handoff: HANDOFF, files: {} }
for (const f of files) {
  const rel = f.replace(/^site\//, '')
  const buf = execFileSync('git', ['-C', src, 'cat-file', 'blob', `${PIN}:${f}`], { maxBuffer: 64 << 20 })
  const dest = join(out, rel)
  mkdirSync(join(dest, '..'), { recursive: true })
  writeFileSync(dest, buf)
  manifest.files[rel] = { blob: git('rev-parse', `${PIN}:${f}`), sha256: createHash('sha256').update(buf).digest('hex'), bytes: buf.length }
}
writeFileSync(join(out, 'MANIFEST.json'), JSON.stringify(manifest, null, 1))
console.log(`pinned ${files.length} files from ${PIN.slice(0, 8)}`)
