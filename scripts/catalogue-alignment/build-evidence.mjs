#!/usr/bin/env node
// Project CA (#618): parse the cached official pages and reconcile them with a read-only legacy export.
//
//   node scripts/catalogue-alignment/build-evidence.mjs --cache <fetch out dir> --legacy <legacy.json> --out <dir>
//        [--catalogue-text-toto <txt>] [--catalogue-text-inax <txt>]
//
// <legacy.json> is a read-only export of the retained TOTO/INAX sanitary rows (id, sku, b=brand slug, sub, pt, ...).
// Writes, outside the repository: official-<brand>.jsonl (full parsed evidence, private), reconcile-<brand>.json
// (per-row result, private) and summary.json (aggregates + small samples: safe to publish).
// Deterministic: the same cache and export give byte-identical output (no timestamps in the outputs).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readManifest } from './fetch-official.mjs'
import { byCodePoint, sha256 } from './html.mjs'
import { parseOfficial, PARSER_VERSION } from './parse-official.mjs'
import { indexOfficial, reconcile, RECONCILE_VERSION } from './reconcile.mjs'
import { catalogueRecords } from './parse-catalogue-text.mjs'
import { groupHint } from './group-hints.mjs'

// Official catalogues current on 2026-12-01 (text produced manually with `pdftotext -layout`; PDFs are not committed).
export const CATALOGUES = Object.freeze({
  toto: { url: 'https://vn.toto.com/wp-content/uploads/uploads-server/260619_GenCat%202026%20(1).pdf', version: 'TOTO GenCat 2026 (PDF modified 2026-06-19)' },
  inax: { url: 'https://www.inax.com.vn/wp-content/uploads/2026/10/Cataogue_A5_Ver_042026.pdf', version: 'INAX Catalogue A5 Ver 04/2026' },
})

export function loadOfficial(cacheDir, brand) {
  const dir = join(cacheDir, brand)
  const latest = new Map()
  for (const m of readManifest(join(dir, 'manifest.jsonl'))) latest.set(m.url, m)
  const records = []
  const failures = []
  for (const [url, m] of [...latest].sort(([a], [b]) => byCodePoint(a, b))) {
    const file = join(dir, 'pages', `${sha256(url)}.html`)
    if (m.status !== 200 || !existsSync(file)) { failures.push({ url, status: m.status }); continue }
    const html = readFileSync(file, 'utf8')
    const r = parseOfficial(brand, html, url)
    r.page_sha256 = sha256(html)
    records.push(r)
  }
  return { records, failures, urls: existsSync(join(dir, 'urls.txt')) ? readFileSync(join(dir, 'urls.txt'), 'utf8').split('\n').filter(Boolean).length : null }
}

export function summarise(brand, loaded, rec, legacyRows, sampleSize = 5) {
  const recs = loaded.records
  const missingCode = recs.filter((r) => !r.product_code)
  const priced = recs.filter((r) => r.list_price_vnd != null)
  const withFinishes = recs.filter((r) => (r.finishes ?? []).filter((f) => !/#PARENT$/i.test(f.code)).length > 0)
  const sections = {}
  for (const r of recs) { const k = r.site_section ?? '(toto page)'; sections[k] = (sections[k] ?? 0) + 1 }
  const legacyById = new Map(legacyRows.map((r) => [r.id, r]))
  const samples = {}
  for (const r of rec.results) {
    samples[r.class] ??= []
    if (samples[r.class].length < sampleSize) {
      const l = legacyById.get(r.id)
      samples[r.class].push({ legacy_id: r.id, legacy_sku: r.sku, legacy_type: l?.pt ?? null, official: r.items.map((k) => { const o = rec._items.get(k); return o ? (o.page_title_code ? `${o.page_title_code} | ${o.product_code}` : o.product_code) : k }) })
    }
  }
  const byType = {}
  for (const r of rec.results) {
    const t = legacyById.get(r.id)?.pt ?? '(none)'
    byType[t] ??= { legacy: 0 }
    byType[t].legacy++
    byType[t][r.class] = (byType[t][r.class] ?? 0) + 1
  }
  // Evidence matrix by legacy group: legacy side uses the stored DPG group; official side uses the wording hint.
  const matrix = {}
  const cell = (g) => (matrix[g] ??= { legacy_rows: 0, legacy_active: 0, exact: 0, candidate: 0, combination_or_partial: 0, conflict: 0, no_official_evidence: 0, official_items: 0, official_items_exact_linked: 0, official_items_without_legacy: 0 })
  for (const r of rec.results) {
    const l = legacyById.get(r.id)
    const m = cell(l?.sub ?? '(none)')
    m.legacy_rows++
    if (l?.a) m.legacy_active++
    if (r.class === 'exact_official_code') m.exact++
    else if (r.class.startsWith('candidate_')) m.candidate++
    else if (r.class === 'dpg_combination_components_official' || r.class === 'partial_components_official') m.combination_or_partial++
    else if (r.class.startsWith('conflict')) m.conflict++
    else m.no_official_evidence++
  }
  const exactItems = new Set(rec.results.filter((r) => r.class === 'exact_official_code').flatMap((r) => r.items))
  const anyItems = new Set(rec.results.flatMap((r) => r.items))
  for (const [key, o] of rec._items) {
    if (o.source === 'catalogue_pdf' && (o.sources ?? []).length === 1) continue // catalogue-only mentions are counted separately
    const m = cell(groupHint(o))
    m.official_items++
    if (exactItems.has(key)) m.official_items_exact_linked++
    if (!anyItems.has(key)) m.official_items_without_legacy++
  }
  const catalogueOnly = [...rec._items.values()].filter((o) => o.source === 'catalogue_pdf' && (o.sources ?? []).length === 1).length
  return {
    brand,
    parser: PARSER_VERSION,
    reconcile: RECONCILE_VERSION,
    official: { urls_in_sitemap_scope: loaded.urls, pages_parsed: recs.length, catalogue_codes: loaded.catalogue ?? 0, fetch_failures: loaded.failures.length, missing_product_code: missingCode.length, priced: priced.length, pages_with_published_finish_variants: withFinishes.length, sections },
    reconciliation: { denominators: rec.denominators, counts: rec.counts, duplicate_groups: rec.duplicates.length, legacy_rows_in_duplicate_groups: rec.duplicates.reduce((n, d) => n + d.legacy_ids.length, 0), review_groups: rec.review_groups.length, official_items_without_legacy: rec.official_without_legacy.length },
    matrix,
    catalogue_only_codes: catalogueOnly,
    by_legacy_type: byType,
    samples,
  }
}

async function main(argv) {
  const arg = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : undefined }
  const cache = arg('cache'), legacyPath = arg('legacy'), out = arg('out')
  if (!cache || !legacyPath || !out) throw new Error('usage: --cache <dir> --legacy <file> --out <dir>')
  mkdirSync(out, { recursive: true })
  const legacy = JSON.parse(readFileSync(legacyPath, 'utf8')).map((r) => ({ ...r, brand: String(r.b).toUpperCase() }))
  const summary = { legacy_export_sha256: sha256(readFileSync(legacyPath)), brands: {} }
  for (const brand of ['toto', 'inax']) {
    if (!existsSync(join(cache, brand))) continue
    const loaded = loadOfficial(cache, brand)
    const B = brand.toUpperCase()
    const catText = arg(`catalogue-text-${brand}`)
    const catalogue = catText ? catalogueRecords(readFileSync(catText, 'utf8'), B, CATALOGUES[brand]) : []
    loaded.catalogue = catalogue.length
    writeFileSync(join(out, `official-${brand}.jsonl`), [...loaded.records, ...catalogue].map((r) => JSON.stringify(r)).join('\n') + '\n')
    const rec = reconcile(legacy, [...loaded.records, ...catalogue], B)
    writeFileSync(join(out, `reconcile-${brand}.json`), JSON.stringify(rec, null, 1))
    const { items } = indexOfficial([...loaded.records, ...catalogue])
    summary.brands[B] = summarise(B, loaded, { ...rec, _items: items }, legacy.filter((r) => r.brand === B))
  }
  writeFileSync(join(out, 'summary.json'), JSON.stringify(summary, null, 2))
  console.log(JSON.stringify(Object.fromEntries(Object.entries(summary.brands).map(([b, s]) => [b, { official: s.official.pages_parsed, ...s.reconciliation }]))))
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).catch((e) => { console.error(e); process.exit(1) })
}

