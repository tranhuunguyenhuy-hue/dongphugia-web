#!/usr/bin/env node
// Read-only SEO audit (R04 #698 C1): fetches a sitemap and checks every URL it lists against what the server really answers.
// Per URL: HTTP status (no redirect following), robots meta + X-Robots-Tag, canonical (must equal the URL itself), title, meta description, JSON-LD types.
// Usage: node scripts/seo/audit-sitemap.mjs <origin> <out-dir> [concurrency=2] [sample=0] [delayMs=300]
//   sample=N checks about N URLs spread evenly over the sitemap (0 = every URL). Be gentle with Production: each uncached product page reads the catalogue.
// Only reads public pages (GET, at most one per URL, the body is cut after </head>). No cookies, no credentials, no writes.
import { mkdirSync, writeFileSync } from 'node:fs'

const [origin, outDir, conc = '2', limit = '0', delay = '300'] = process.argv.slice(2)
if (!origin || !outDir) throw new Error('usage: audit-sitemap.mjs <origin> <out-dir> [concurrency] [limit]')
mkdirSync(outDir, { recursive: true })
const base = origin.replace(/\/$/, '')
const sm = await (await fetch(`${base}/sitemap.xml`)).text()
let locs = [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1].replace(/&amp;/g, '&'))
if (Number(limit) > 0 && locs.length > Number(limit)) { const step = locs.length / Number(limit); locs = Array.from({ length: Number(limit) }, (_, i) => locs[Math.floor(i * step)]) }

const dec = s => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
async function check(url) {
  const r = { url, status: 0, canonical: null, robots: null, xrobots: null, title: null, description: null, jsonld: [], error: null }
  try {
    const res = await fetch(url, { redirect: 'manual', headers: { 'user-agent': 'dpg-seo-audit/1 (read-only)' } })
    r.status = res.status; r.xrobots = res.headers.get('x-robots-tag')
    if (res.status === 200 && res.body) {
      const reader = res.body.getReader(), dc = new TextDecoder(); let html = ''
      for (;;) { const { done, value } = await reader.read(); if (done) break; html += dc.decode(value, { stream: true }); if (html.includes('</head>')) { await reader.cancel(); break } }
      r.canonical = (/<link rel="canonical" href="([^"]+)"/.exec(html) ?? [])[1] ?? null
      if (r.canonical) r.canonical = dec(r.canonical)
      r.robots = (/<meta name="robots" content="([^"]+)"/.exec(html) ?? [])[1] ?? null
      r.title = dec((/<title>([^<]*)<\/title>/.exec(html) ?? [])[1] ?? '') || null
      r.description = dec((/<meta name="description" content="([^"]*)"/.exec(html) ?? [])[1] ?? '') || null
      r.jsonld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap(m => { try { const j = JSON.parse(m[1]); return (Array.isArray(j) ? j : [j]).map(x => x['@type']) } catch { return ['INVALID'] } })
    }
  } catch (e) { r.error = String(e.message ?? e).slice(0, 100) }
  return r
}
const results = new Array(locs.length); let next = 0, done = 0
await Promise.all(Array.from({ length: Number(conc) }, async () => {
  for (;;) { const i = next++; if (i >= locs.length) return; results[i] = await check(locs[i]); await new Promise(r => setTimeout(r, Number(delay))); if (++done % 500 === 0) console.error(`${done}/${locs.length}`) }
}))

const count = (f) => results.filter(f).length
const kind = u => u.startsWith(`${base}/san-pham/`) ? 'product' : u.includes('/danh-muc/') ? 'category' : u.includes('/bai-viet') ? 'article' : 'other'
const dup = key => { const m = new Map(); for (const r of results) if (r[key]) m.set(r[key], (m.get(r[key]) ?? 0) + 1); return [...m.values()].filter(n => n > 1).reduce((a, n) => a + n, 0) }
const summary = {
  origin: base, at: new Date().toISOString(), urls: results.length, unique: new Set(locs).size,
  status: Object.fromEntries([...new Set(results.map(r => r.status))].sort().map(s => [s, count(r => r.status === s)])),
  errors: count(r => r.error), notOk: results.filter(r => r.status !== 200).slice(0, 20).map(r => [r.url, r.status, r.error]),
  canonicalMissing: count(r => r.status === 200 && !r.canonical), canonicalMismatch: results.filter(r => r.status === 200 && r.canonical && r.canonical !== r.url).slice(0, 20).map(r => [r.url, r.canonical]),
  canonicalMismatchCount: count(r => r.status === 200 && r.canonical && r.canonical !== r.url),
  noindexMeta: count(r => /noindex/i.test(r.robots ?? '')), noindexHeader: count(r => /noindex/i.test(r.xrobots ?? '')),
  withDescription: count(r => r.description), withJsonLd: count(r => r.jsonld.length), jsonLdTypes: Object.fromEntries([...new Set(results.flatMap(r => r.jsonld))].map(t => [t, count(r => r.jsonld.includes(t))])),
  titlesInDuplicateGroups: dup('title'), descriptionsInDuplicateGroups: dup('description'),
  byKind: Object.fromEntries(['product', 'category', 'article', 'other'].map(k => [k, count(r => kind(r.url) === k)])),
}
writeFileSync(`${outDir}/summary.json`, JSON.stringify(summary, null, 1) + '\n')
writeFileSync(`${outDir}/urls.csv`, 'url,status,canonical_ok,robots,xrobots,title,has_description,jsonld\n' + results.map(r => [r.url, r.status, r.canonical === r.url, r.robots ?? '', r.xrobots ?? '', JSON.stringify(r.title ?? ''), !!r.description, r.jsonld.join('|')].join(',')).join('\n') + '\n')
console.log(JSON.stringify(summary, null, 1))
