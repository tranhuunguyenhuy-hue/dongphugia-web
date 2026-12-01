// Project CA (#618): deterministic reconciliation of legacy DPG rows against manufacturer evidence.
// Pure functions only. A legacy row is never declared a verified manufacturer item by this code: the strongest
// automatic outcome is `exact_official_code` (the raw legacy code equals a code the manufacturer itself publishes).
// Everything weaker is a CANDIDATE that needs review; nothing is grouped, merged or invented.
import { matchKey } from './html.mjs'

export const RECONCILE_VERSION = 'ca-reconcile/1'

/**
 * Manufacturer adapters: the only place where brand-specific code conventions live. Each rule must cite official
 * evidence for its meaning; a rule produces candidates, never verified matches.
 */
export const ADAPTERS = Object.freeze({
  TOTO: {
    // Official pages publish finish-specific codes as "<base>#<finish>" (e.g. a finish selector listing
    // TLG01309BB#MBL), and wall-hung sets as component codes joined by "/" with one trailing finish
    // (e.g. CW522EA/TCF796CZ/WH172AT/MB171M#SS).
    finishSeparator: '#',
    setSeparator: '/',
  },
  INAX: {
    // The 2026 official catalogue lists one colour pair as AC-G216VN/BW1 | AC-G216VN/BKG, i.e. "/<colour>" is an
    // official colour suffix. Most official INAX item codes carry no suffix; legacy (Hita) codes append /BW1.
    colourSuffix: /\/(BW1|BKG)$/,
    comboSeparator: '+',
  },
})

/** Index of every code the manufacturer publishes, keyed by matchKey -> [{itemKey, role}] */
export function indexOfficial(records) {
  const index = new Map()
  const baseIndex = new Map() // code without a TOTO "#finish" suffix -> items; used for candidate rules only
  const items = new Map()
  const add = (code, itemKey, role) => {
    if (!code) return
    const k = matchKey(code)
    if (!index.has(k)) index.set(k, [])
    const list = index.get(k)
    if (!list.some((x) => x.itemKey === itemKey && x.role === role)) list.push({ itemKey, role, code })
    if (role === 'finish_code') return // a sibling finish is never the base of another finish
    const b = k.replace(/#[^/]*$/, '')
    if (!baseIndex.has(b)) baseIndex.set(b, new Set())
    baseIndex.get(b).add(itemKey)
  }
  // Identity = the manufacturer's own item code within brand+market. The same code seen in several official sources
  // (product page, catalogue PDF) is ONE item with several sources, never two items.
  const keyOf = (r, code) => `${r.brand}:${r.market}:${matchKey(code)}`
  const remember = (key, r, extra = {}) => {
    const prev = items.get(key)
    if (!prev) { items.set(key, { ...r, ...extra, sources: [r.canonical_url || r.url] }); return }
    const src = r.canonical_url || r.url
    if (!prev.sources.includes(src)) prev.sources = [...prev.sources, src].sort()
    // Prefer a product page over a catalogue mention as the descriptive record.
    if (prev.source === 'catalogue_pdf' && r.source !== 'catalogue_pdf') items.set(key, { ...r, ...extra, sources: prev.sources })
  }
  const sorted = [...records].sort((a, b) => String(a.canonical_url || a.url).localeCompare(String(b.canonical_url || b.url)))
  for (const r of sorted) {
    if (!r.product_code) continue
    const itemKey = keyOf(r, r.product_code)
    remember(itemKey, r)
    add(r.product_code, itemKey, 'product_code')
    if (r.page_title_code && r.page_title_code !== r.product_code) add(r.page_title_code, itemKey, 'page_title_code')
    // A published finish code is its own manufacturer item (own code and price), related to the page's item.
    for (const f of r.finishes ?? []) {
      if (!f.code || /#PARENT$/i.test(f.code) || matchKey(f.code) === matchKey(r.product_code)) continue
      const finishKey = keyOf(r, f.code)
      remember(finishKey, { ...r, product_code: f.code, page_title_code: null, finishes: [], list_price_vnd: f.list_price_vnd ?? null }, { finish_of: itemKey })
      add(f.code, finishKey, 'finish_code')
    }
  }
  return { index, baseIndex, items }
}

const uniqItems = (hits) => [...new Set(hits.map((h) => h.itemKey))]

function totoComponents(code) {
  // Split a TOTO set code into component base codes; finish suffixes are dropped ONLY for this comparison.
  return String(code).split('/').map((c) => matchKey(c).replace(/#.*$/, '')).filter(Boolean).sort()
}

/** Classify one legacy row. Returns { class, items: [itemKey...], rule } */
export function classifyLegacy(row, brand, official) {
  const { index, items } = official
  const key = matchKey(row.sku)
  const exact = index.get(key)
  if (exact) {
    const ids = uniqItems(exact)
    return ids.length === 1
      ? { class: 'exact_official_code', items: ids, rule: exact[0].role }
      : { class: 'conflict_multiple_official', items: ids, rule: 'same code on several official pages' }
  }
  if (brand === 'INAX' && ADAPTERS.INAX.colourSuffix.test(key)) {
    const base = key.replace(ADAPTERS.INAX.colourSuffix, '')
    const hit = index.get(base)
    if (hit) return { class: 'candidate_documented_suffix', items: uniqItems(hit), rule: 'INAX colour suffix /BW1|/BKG on an official base code' }
  }
  if (brand === 'TOTO' && key.includes('#') && !key.includes('/')) {
    // TOTO's own site writes some system codes without the "#" (MS885DE2XW beside MS885DW24#XW).
    const noHash = index.get(key.replace('#', ''))
    if (noHash) return { class: 'candidate_same_code_without_hash', items: uniqItems(noHash), rule: 'official code is written without "#"' }
    const hit = official.baseIndex.get(key.replace(/#[^/]*$/, ''))
    if (hit) return { class: 'candidate_base_code_finish_unverified', items: [...hit].sort(), rule: 'official base code; this exact finish code is not published' }
  }
  if (brand === 'TOTO' && key.includes('/')) {
    const comps = totoComponents(key).join('|')
    const hits = []
    for (const [itemKey, r] of items) {
      for (const c of [r.page_title_code, r.product_code]) {
        if (c && c.includes('/') && totoComponents(c).join('|') === comps) { hits.push(itemKey); break }
      }
    }
    if (hits.length === 1) return { class: 'candidate_same_component_codes', items: hits, rule: 'same component codes as an official set; finish placement differs' }
    if (hits.length > 1) return { class: 'conflict_multiple_official', items: hits, rule: 'component codes match several official sets' }
  }
  const sep = brand === 'TOTO' ? '/' : brand === 'INAX' ? '+' : null
  if (sep && key.includes(sep)) {
    const parts = key.replace(brand === 'INAX' ? ADAPTERS.INAX.colourSuffix : /$^/, '').split(sep).filter(Boolean)
    const found = parts.filter((p) => index.has(p) || official.baseIndex.has(p.replace(/#.*$/, '')))
    if (found.length === parts.length) return { class: 'dpg_combination_components_official', items: [], rule: 'every component is official but the combination is not published' }
    if (found.length) return { class: 'partial_components_official', items: [], rule: `${found.length}/${parts.length} components official` }
  }
  return { class: 'no_official_evidence', items: [], rule: 'absent from captured official pages (absence is not discontinuation)' }
}

/** Reconcile a whole brand. Deterministic: sorted inputs give byte-identical output. */
export function reconcile(legacyRows, officialRecords, brand) {
  const official = indexOfficial(officialRecords.filter((r) => r.brand === brand))
  const rows = legacyRows.filter((r) => r.brand === brand).slice().sort((a, b) => a.id - b.id)
  const results = rows.map((r) => ({ id: r.id, sku: r.sku, ...classifyLegacy(r, brand, official) }))
  const byItem = new Map()
  const exactByItem = new Map()
  for (const r of results) for (const it of r.items) {
    if (!byItem.has(it)) byItem.set(it, [])
    byItem.get(it).push(r.id)
    if (r.class === 'exact_official_code') { if (!exactByItem.has(it)) exactByItem.set(it, []); exactByItem.get(it).push(r.id) }
  }
  // Duplicate identity = two or more legacy rows carrying an exact official code of the same manufacturer item.
  const duplicates = [...exactByItem].filter(([, ids]) => ids.length > 1).map(([item, ids]) => ({ item, legacy_ids: ids }))
  // Review groups = an official item that several legacy rows point at, at least one of them only as a candidate.
  const reviewGroups = [...byItem].filter(([it, ids]) => ids.length > 1 && (exactByItem.get(it)?.length ?? 0) < ids.length).map(([item, ids]) => ({ item, legacy_ids: ids }))
  const officialWithoutLegacy = [...official.items.keys()].filter((k) => !byItem.has(k)).sort()
  const counts = {}
  for (const r of results) counts[r.class] = (counts[r.class] ?? 0) + 1
  return {
    version: RECONCILE_VERSION,
    brand,
    denominators: { legacy_rows: rows.length, official_items: official.items.size, official_codes: official.index.size },
    counts,
    duplicates,
    review_groups: reviewGroups,
    official_without_legacy: officialWithoutLegacy,
    results,
  }
}
