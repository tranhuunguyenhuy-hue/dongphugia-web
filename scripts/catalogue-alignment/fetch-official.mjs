#!/usr/bin/env node
// Project CA (#618): manually initiated, polite, resumable fetch of PUBLIC official manufacturer pages for research.
// Not a crawler service: no schedule, no database write, no credentials. Sequential, >= 1 request/second,
// robots-allowed paths only (both sites disallow only admin/search paths), cached so a rerun re-fetches nothing.
// Output stays OUTSIDE the repository (raw pages are third-party content; only aggregates and samples are committed).
//
//   node scripts/catalogue-alignment/fetch-official.mjs --brand toto|inax --out <dir> [--delay-ms 1200] [--limit N]
//
// Writes <out>/<brand>/pages/<sha256(url)>.html and appends one JSON line per URL to <out>/<brand>/manifest.jsonl.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { sha256 } from './html.mjs'

export const SOURCES = Object.freeze({
  toto: {
    sitemaps: [1, 2, 3, 4, 5].map((i) => `https://vn.toto.com/product-sitemap${i === 1 ? '' : i}.xml`),
    // Vietnamese product pages only: the /en/ mirror and the bare /product/ archive are excluded.
    include: (u) => /^https:\/\/vn\.toto\.com\/[^/]+\/$/.test(u) && !/\/(en|product)\/$/.test(u),
  },
  inax: {
    sitemaps: ['https://www.inax.com.vn/product-sitemap.xml'],
    // Vietnamese sanitary sections only; tiles (floor/wall/pool/imported/ecocarat/japanese tiles) are out of V1 scope.
    include: (u) => /^https:\/\/www\.inax\.com\.vn\/vi\/products\/(toilet|shower-toilet|basin|bathroom-faucet|kitchent-faucet|shower|bathtub|urinal|accessories|bidet-sanitary-ware)\/[^/]+\/$/.test(u),
  },
})

export function sitemapLocs(xml) {
  return [...String(xml).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim()).filter((u) => !/\.(png|jpe?g|webp|gif|svg|pdf)$/i.test(u))
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function get(url, ua) {
  const res = await fetch(url, { headers: { 'user-agent': ua, 'accept-language': 'vi-VN,vi;q=0.9' }, redirect: 'follow' })
  return { status: res.status, finalUrl: res.url, body: await res.text() }
}

async function main(argv) {
  const arg = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d }
  const brand = arg('brand')
  const out = arg('out')
  const delay = Math.max(1000, Number(arg('delay-ms', '1200')))
  const limit = Number(arg('limit', '0')) || Infinity
  if (!SOURCES[brand] || !out) throw new Error('usage: --brand toto|inax --out <dir>')
  const ua = 'Mozilla/5.0 (compatible; catalogue-research; manual run)'
  const dir = join(out, brand)
  mkdirSync(join(dir, 'pages'), { recursive: true })
  const urls = new Set()
  for (const sm of SOURCES[brand].sitemaps) {
    const r = await get(sm, ua)
    if (r.status !== 200) throw new Error(`sitemap ${sm} HTTP ${r.status}`)
    for (const u of sitemapLocs(r.body)) if (SOURCES[brand].include(u)) urls.add(u)
    await sleep(delay)
  }
  const list = [...urls].sort()
  writeFileSync(join(dir, 'urls.txt'), list.join('\n') + '\n')
  let fetched = 0, cached = 0, failed = 0
  for (const url of list.slice(0, limit)) {
    const file = join(dir, 'pages', `${sha256(url)}.html`)
    if (existsSync(file)) { cached++; continue }
    try {
      const r = await get(url, ua)
      if (r.status === 200) writeFileSync(file, r.body)
      else failed++
      appendFileSync(join(dir, 'manifest.jsonl'), JSON.stringify({ url, final_url: r.finalUrl, status: r.status, bytes: r.body.length, sha256: sha256(r.body), fetched_at: new Date().toISOString() }) + '\n')
      fetched++
    } catch (e) {
      failed++
      appendFileSync(join(dir, 'manifest.jsonl'), JSON.stringify({ url, status: 0, error: String(e?.message || e), fetched_at: new Date().toISOString() }) + '\n')
    }
    await sleep(delay)
  }
  console.log(`FETCH brand=${brand} urls=${list.length} fetched=${fetched} cached=${cached} failed=${failed}`)
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).catch((e) => { console.error(e); process.exit(1) })
}

export function readManifest(path) {
  if (!existsSync(path)) return []
  return readFileSync(path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
}
