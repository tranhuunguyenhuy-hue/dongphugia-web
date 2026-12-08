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
// Narrow extra pins (the rest of the tree stays at PIN): Contact & Footer v1.0 (Owner-approved R03.3), the MEGA SALE campaign header (R05)
// and the standalone campaign landing (Design Lab preview source).
const EXTRA = [
  { commit: '2b7549427241916b45588663f56bcc0a696427f1', include: ['site/patterns/contact-footer-r03/'], dest: s => s },
  { commit: '2fc030678a871cc84cc0bd5c7f25bf48be7b3421', include: ['site/patterns/unified-header-uh02-r02/mega-sale.html'], dest: s => s },
  { commit: '403463825ede0d05214b3f9c6d50b0ba4944bff0', include: ['site/uudaicuoinam2026/index.html'], dest: s => s },
  // #721 Compact Header R02 (Owner approved; Design Lab main 2dfd2c5): only the two shared header files move, everything else stays at PIN.
  { commit: '441995dfd06159d43931ea08ce8bbc20889de4f1', include: ['site/patterns/commerce-shared/header.css', 'site/patterns/commerce-shared/header.js'], dest: s => s },
]
manifest.extra = EXTRA.map(e => ({ commit: e.commit, paths: e.include }))
for (const e of EXTRA) {
  git('cat-file', '-e', e.commit + '^{commit}')
  for (const f of git('ls-tree', '-r', '--name-only', e.commit, '--', ...e.include).split('\n').filter(Boolean)) {
    const rel = f.replace(/^site\//, '')
    const buf = execFileSync('git', ['-C', src, 'cat-file', 'blob', `${e.commit}:${f}`], { maxBuffer: 64 << 20 })
    const dest = join(out, rel)
    mkdirSync(join(dest, '..'), { recursive: true })
    writeFileSync(dest, buf)
    manifest.files[rel] = { blob: git('rev-parse', `${e.commit}:${f}`), sha256: createHash('sha256').update(buf).digest('hex'), bytes: buf.length }
    // The approved footer page embeds the original logo and Ministry badge as data URIs; they are decoded byte-exact to files (derived, hashed) so pages do not carry them inline.
    if (rel === 'patterns/contact-footer-r03/index.html') {
      const uris = [...buf.toString('utf8').matchAll(/data:image\/png;base64,([A-Za-z0-9+/=]+)/g)].map(m => Buffer.from(m[1], 'base64'))
      if (uris.length !== 2) throw new Error('contact-footer-r03: expected 2 embedded images, found ' + uris.length)
      for (const [name, data] of [['logo.png', uris[0]], ['badge.png', uris[1]]]) {
        const arel = 'patterns/contact-footer-r03/assets/' + name
        mkdirSync(join(out, 'patterns/contact-footer-r03/assets'), { recursive: true })
        writeFileSync(join(out, arel), data)
        manifest.files[arel] = { derived_from: rel, sha256: createHash('sha256').update(data).digest('hex'), bytes: data.length }
      }
    }
  }
}
writeFileSync(join(out, 'MANIFEST.json'), JSON.stringify(manifest, null, 1))
console.log(`pinned ${files.length} files from ${PIN.slice(0, 8)}`)
