#!/usr/bin/env node
// Project CA (#618): per-page manufacturer media/document inventory from the cached pages (no network).
//   node scripts/catalogue-alignment/media/build-manufacturer-media.mjs --cache <fetch out dir> --out <media.json>
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readManifest } from '../fetch-official.mjs'
import { byCodePoint, sha256 } from '../html.mjs'
import { docType, mediaInax, mediaToto } from './extract-media.mjs'

export function inventory(cacheDir, brand) {
  const dir = join(cacheDir, brand)
  const latest = new Map()
  for (const m of readManifest(join(dir, 'manifest.jsonl'))) latest.set(m.url, m)
  const out = []
  for (const [url, m] of [...latest].sort(([a], [b]) => byCodePoint(a, b))) {
    if (m.status !== 200) continue
    const html = readFileSync(join(dir, 'pages', `${sha256(url)}.html`), 'utf8')
    const media = brand === 'toto' ? mediaToto(html) : mediaInax(html)
    out.push({ brand: brand.toUpperCase(), url, canonical_url: (/<link rel="canonical" href="([^"]+)"/i.exec(html) || [])[1] ?? url, ...media, documents: media.documents.map((d) => ({ ...d, type: docType(d.kind || d.label) })) })
  }
  return out
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2)
  const arg = (k) => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : undefined }
  const all = [...inventory(arg('cache'), 'toto'), ...inventory(arg('cache'), 'inax')]
  writeFileSync(arg('out'), JSON.stringify(all))
  console.log(`MEDIA_INVENTORY pages=${all.length}`)
}
