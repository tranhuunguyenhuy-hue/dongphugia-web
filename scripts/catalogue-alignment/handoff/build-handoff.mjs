#!/usr/bin/env node
// Project CA (#618): ONE-TIME packaging of the EXISTING evidence for a future, non-overlapping Codex enrichment workstream.
// Read-only: no recrawl, no hosted access, no new credential. Inputs are Claude's local private working files and a LOCAL catalogue loaded by
// target/run-feasibility.mjs; outputs go to a private directory (the payload) and a sanitized manifest (counts + checksums, no payload).
//   node scripts/catalogue-alignment/handoff/build-handoff.mjs --pg postgresql://postgres@127.0.0.1:55433/<db> --evidence <official-*.jsonl dir> \
//     --mfr-media mfr_media.json --dpg-images dpg_images.json --dpg-docs dpg_docs.json --measured measured.json --out <private dir> [--public <dir>]
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import pg from 'pg'
import { assertLocal } from '../fullscale-validate.mjs'
import { byCodePoint, matchKey } from '../html.mjs'

export const SCHEMA_VERSION = 'ca-handoff/1'
const CAPTURED = '2026-12-01..2026-12-02 (ICT), cached official pages; catalogues GenCat 2026 / INAX 2026'
const NO_IMAGE = /(no-image|dang-cap-nhat|placeholder|productholder)/i
const SHARED_MIN = 20 // an image URL used by this many distinct Cards is shared non-product content (banner), never a product photo
const AMBIGUOUS = /\([A-Z]{1,3}(\/[A-Z]{1,3})+\)/
const DPG_CDN = 'https://dpg-products.b-cdn.net/'

const sha256 = (s) => createHash('sha256').update(s).digest('hex')
const host = (u) => { try { return new URL(u).hostname } catch { return null } }
const key3 = (brand, market, code) => `${brand}|${market}|${code}`
const jsonl = (rows) => rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : '')

export function dpgImageClass(url) {
  const n = url.toLowerCase()
  if (NO_IMAGE.test(n)) return 'placeholder'
  if (/-bvkt\b|ban-ve|bvkt/.test(n)) return 'technical'
  if (/-avt\b/.test(n)) return 'primary'
  if (/-htt-\d+/.test(n)) return 'showroom_photo'
  return 'other'
}
export function dpgDocClass(name, url) {
  const n = (name || '').toLowerCase()
  if (n.includes('bảng giá') || url.includes('price-list')) return 'price_list'
  if (n.includes('catalog')) return 'shared_catalog'
  if (n.includes('thông số kỹ thuật')) return 'spec_sheet'
  if (n.includes('lắp đặt') || n.includes('hdlđ') || n.includes('hdld')) return 'installation'
  if (n.includes('hướng dẫn sử dụng') || n.includes('hdsd')) return 'user_manual'
  if (n.includes('bản vẽ 3d')) return 'cad_3d'
  if (n.includes('bản vẽ 2d') || url.endsWith('.dwg')) return 'cad_2d'
  return 'other'
}
export const docHostClass = (u) => {
  if (!u) return 'empty_slot'
  if (u.startsWith('~H')) return 'third_party_hita'
  if (u.startsWith('~D')) return 'dpg_cdn'
  const h = host(u) || ''
  if (/drive\.google|docs\.google/.test(h)) return 'google_drive'
  if (/box\.com/.test(h)) return 'box'
  if (/toto\.com|inax\.com/.test(h)) return 'manufacturer'
  return 'other'
}
const revisionOf = (u) => (/rev[_-]?(\d{1,3})/i.exec(u || '') || [])[1] ?? null

/** Prioritised, deterministic queue entry for one Card. Nothing is inferred: every blocker names the observed gap and where to look. */
export function queueEntry(card) {
  const blockers = []
  const optional = []
  const ready = card.options.some((o) => o.ready)
  const inScope = card.kind !== 'kitchen_out_of_scope'
  if (!inScope) return null
  if (card.options.length === 0) blockers.push({ class: 'identity', field: 'sellable_code', reason: 'placeholder_only', note: 'official page exposes only a #PARENT placeholder; no sellable code to enrich' })
  for (const o of card.options) {
    if (o.status === 'held') blockers.push({ class: 'identity', field: 'code', option_key: o.key, reason: o.held_reason, note: 'identity conflict: resolved by Claude/Admin, not by enrichment' })
  }
  if (card.type48_hint == null) blockers.push({ class: 'decision', field: 'type48', reason: 'unassigned_type', note: 'needs a DPG taxonomy decision (PM); the official wording did not map to one of the 48 types' })
  if (card.kind === 'part') blockers.push({ class: 'review', field: 'kind', reason: 'part_own_review', note: 'parts/installation items need their own D12 review before publication' })
  for (const o of card.options.filter((x) => x.status !== 'held')) {
    const gaps = o.essential_missing.filter((f) => !o.essential_from_dpg.includes(f))
    if (gaps.length) blockers.push({ class: 'enrich', field: 'essential_facts', option_key: o.key, missing: gaps, reason: 'essential_fact_missing', note: 'not on the official page and not stated by the matched DPG row; look in the official catalogue PDFs/spec sheets' })
    if (!o.has_specs) blockers.push({ class: 'enrich', field: 'specs', option_key: o.key, reason: 'no_spec_lines_or_dimensions', note: 'official page published no spec lines and no dimensions' })
    if (!o.has_media) blockers.push({ class: 'enrich', field: 'image', option_key: o.key, reason: 'no_real_image', note: 'no non-placeholder image from either source' })
    if (o.description_chars === 0) optional.push({ field: 'description', option_key: o.key })
    if (!o.dimensions) optional.push({ field: 'dimensions', option_key: o.key })
    if (!o.dpg_price_available) optional.push({ field: 'price', option_key: o.key, note: 'no reusable DPG price: RFQ only (Liên hệ báo giá)' })
  }
  const rank = (b) => ({ enrich: 1, decision: 2, review: 3, identity: 4 }[b.class])
  const top = blockers.length ? Math.min(...blockers.map(rank)) : 5
  return { schema: `${SCHEMA_VERSION}/queue`, card_key: card.key, brand: card.brand, type48_hint: card.type48_hint, kind: card.kind, ready, priority: ready ? 6 : top,
    priority_label: ready ? 'optional-only' : ['', 'enrichable-blocker', 'needs-decision', 'needs-review', 'identity', 'none'][top], blockers, optional }
}

async function main(argv) {
  const arg = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : undefined }
  const url = arg('pg'); assertLocal(url)
  const out = arg('out'); mkdirSync(out, { recursive: true })
  const read = (p) => JSON.parse(readFileSync(p, 'utf8'))
  const mfr = read(arg('mfr-media')); const dpgImages = read(arg('dpg-images')); const dpgDocs = read(arg('dpg-docs')); const measured = read(arg('measured'))
  const official = ['toto', 'inax'].flatMap((b) => readFileSync(`${arg('evidence')}/official-${b}.jsonl`, 'utf8').split('\n').filter(Boolean).map(JSON.parse))
  const c = new pg.Client({ connectionString: url }); await c.connect()
  const q = async (sql, p = []) => (await c.query(sql, p)).rows

  // ---- Cards and options (the local catalogue is the single source; DPG prices are reduced to availability + basis) ----
  const cards = await q(`select p.id, p.brand, p.market, p.product_key, p.official_title, p.display_name, p.type48, p.kind, p.lifecycle, d.url source_url, d.content_sha256 source_sha256, d.version parser,
      exists (select 1 from dpg_catalog.code_conflict cc where cc.brand=p.brand and cc.market=p.market and cc.code_key = upper(regexp_replace(p.product_key,'\\s','','g'))) listing_conflict
    from dpg_catalog.product p left join dpg_catalog.source_document d on d.id = p.source_document_id order by p.brand collate "C", p.market collate "C", p.product_key collate "C"`)
  const skus = await q(`select s.id, s.product_id, s.mfr_code, s.option_label, s.is_option, s.status, s.specs, s.dimensions, s.msrp_vnd::bigint msrp_vnd, s.msrp_promo_vnd::bigint msrp_promo_vnd, s.description_chars,
      s.essential_missing, s.essential_from_dpg, r.data_ready, r.media_any, r.specs_any, pr.basis price_basis, l.match link_match, l.rule link_rule
    from dpg_catalog.sku s join dpg_catalog.sku_readiness r on r.sku_id = s.id
    left join dpg_catalog.price pr on pr.sku_id = s.id and pr.status = 'valid'
    left join lateral (select match, rule from dpg_catalog.legacy_link x where x.sku_id = s.id and x.match in ('exact','adapter_rule') order by x.legacy_product_id limit 1) l on true
    order by s.id`)
  const codes = await q(`select sku_id, raw_code, role from dpg_catalog.code order by sku_id, id`)
  const links = await q(`select sku_id, legacy_product_id from dpg_catalog.legacy_link where match in ('exact','adapter_rule')`)
  const byProduct = new Map(); for (const s of skus) { if (!byProduct.has(s.product_id)) byProduct.set(s.product_id, []); byProduct.get(s.product_id).push(s) }
  const codesBySku = new Map(); for (const k of codes) { if (!codesBySku.has(k.sku_id)) codesBySku.set(k.sku_id, []); codesBySku.get(k.sku_id).push({ code: k.raw_code, role: k.role }) }
  const cardKeyOfId = new Map(); const optionKeyOfSku = new Map(); const optionKeyOfCode = new Map(); const cardKeyOfUrl = new Map(); const skuOfLegacy = new Map()
  const items = cards.map((p) => {
    const key = key3(p.brand, p.market, p.product_key)
    cardKeyOfId.set(p.id, key); if (p.source_url) cardKeyOfUrl.set(p.source_url, key)
    const options = (byProduct.get(p.id) ?? []).map((s) => {
      const okey = key3(p.brand, p.market, s.mfr_code); optionKeyOfSku.set(s.id, { card: key, option: okey })
      for (const k of codesBySku.get(s.id) ?? []) optionKeyOfCode.set(`${p.brand}|${matchKey(k.code)}`, okey)
      return {
        key: okey, mfr_code: s.mfr_code, option_label: s.option_label, is_option: s.is_option, status: s.status,
        held_reason: s.status !== 'held' ? null : p.listing_conflict ? 'code_conflict' : AMBIGUOUS.test(s.mfr_code) ? 'ambiguous_code' : 'held_other',
        specs: s.specs, dimensions: s.dimensions, msrp_vnd: s.msrp_vnd == null ? null : Number(s.msrp_vnd), msrp_promo_vnd: s.msrp_promo_vnd == null ? null : Number(s.msrp_promo_vnd),
        description_chars: s.description_chars, essential_missing: s.essential_missing, essential_from_dpg: s.essential_from_dpg,
        codes: codesBySku.get(s.id) ?? [], dpg_link: s.link_match ? { match: s.link_match, rule: s.link_rule } : null,
        dpg_price_available: s.price_basis != null, dpg_price_basis: s.price_basis ?? null, ready: s.data_ready, has_media: s.media_any, has_specs: s.specs_any,
      }
    })
    return { schema: `${SCHEMA_VERSION}/item`, key, brand: p.brand, market: p.market, product_key: p.product_key, official_title: p.official_title, type48_hint: p.type48, kind: p.kind, lifecycle: p.lifecycle,
      source: { url: p.source_url, sha256: p.source_sha256, parser: p.parser, captured: CAPTURED }, options }
  })
  for (const l of links) { const o = optionKeyOfSku.get(l.sku_id); if (o) skuOfLegacy.set(l.legacy_product_id, o) }

  // ---- Image manifest: manufacturer inventory (cached pages) + DPG export for exactly linked items; policy flags only, no selection is made here ----
  const images = []
  const push = (r) => images.push({ schema: `${SCHEMA_VERSION}/image`, ...r })
  for (const pg_ of mfr) {
    const card = cardKeyOfUrl.get(pg_.canonical_url) ?? cardKeyOfUrl.get(pg_.url); if (!card) continue
    const add = (img, role, option_key = null, primary = false) => push({ card_key: card, option_key, source: 'manufacturer_site', url: img.url, host: host(img.url), role, primary, alt: img.alt ?? null })
    ;(pg_.main ?? []).forEach((m, i) => add(m, NO_IMAGE.test(m.url) ? 'placeholder' : 'photo', null, i === 0))
    for (const d of pg_.description ?? []) add(d, d.role === 'technical' ? 'technical' : 'description')
    for (const f of pg_.finishes ?? []) if (f.url) add(f, NO_IMAGE.test(f.url) ? 'placeholder' : 'option', optionKeyOfCode.get(`${pg_.brand}|${matchKey(f.code)}`) ?? null)
  }
  for (const [pid, rel, type, , alt] of dpgImages) {
    const hit = skuOfLegacy.get(pid); if (!hit) continue
    const url = rel.startsWith('~') ? DPG_CDN + rel.slice(1) : rel
    const cls = dpgImageClass(url)
    push({ card_key: hit.card, option_key: hit.option, source: 'dpg_cdn', url, host: host(url), role: { primary: 'photo', technical: 'technical', showroom_photo: 'showroom_photo', placeholder: 'placeholder', other: 'photo' }[cls], primary: type === 'main', alt: alt || null, dpg_class: cls })
  }
  const usedBy = new Map(); for (const i of images) { if (!usedBy.has(i.url)) usedBy.set(i.url, new Set()); usedBy.get(i.url).add(i.card_key) }
  const multiFinish = new Set(items.filter((i) => i.options.some((o) => o.is_option)).map((i) => i.key))
  for (const i of images) {
    const n = usedBy.get(i.url).size
    const m = measured[i.url]
    i.measured = m?.ok ? { format: m.format, w: m.w, h: m.h, bytes: m.bytes, sha256: m.sha256 } : null
    i.flags = { placeholder: i.role === 'placeholder', shared_by_cards: n, shared_banner: n >= SHARED_MIN, showroom_may_show_price_tag: i.role === 'showroom_photo',
      multi_finish_composite_risk: i.source === 'dpg_cdn' && i.option_key == null && multiFinish.has(i.card_key) }
    const why = []
    if (i.flags.placeholder) why.push('placeholder_url')
    if (i.flags.shared_banner) why.push(`shared_by_${n}_cards`)
    if (i.flags.showroom_may_show_price_tag) why.push('showroom_photo_hold_for_review')
    i.selection = { status: why.length ? 'excluded_or_hold' : 'candidate', selected: null, evidence: why }
  }
  images.sort((a, b) => byCodePoint(`${a.card_key}|${a.source}|${a.url}`, `${b.card_key}|${b.source}|${b.url}`))

  // ---- Document manifest ----
  const documents = []
  for (const pg_ of mfr) {
    const card = cardKeyOfUrl.get(pg_.canonical_url) ?? cardKeyOfUrl.get(pg_.url); if (!card) continue
    for (const d of pg_.documents ?? []) documents.push({ schema: `${SCHEMA_VERSION}/document`, card_key: card, source: 'manufacturer_page', type: d.type, label: d.label, url: d.url || null, host_class: docHostClass(d.url), revision_hint: revisionOf(d.url), empty_slot: !d.url })
  }
  for (const [pid, rel, , , size, name] of dpgDocs) {
    const hit = skuOfLegacy.get(pid); if (!hit) continue
    const cls = dpgDocClass(name, rel)
    documents.push({ schema: `${SCHEMA_VERSION}/document`, card_key: hit.card, option_key: hit.option, source: 'dpg_existing', type: cls, label: name || null, url_ref: rel, host_class: docHostClass(rel), revision_hint: revisionOf(rel), empty_slot: false,
      not_item_document: cls === 'shared_catalog' || cls === 'price_list', bytes: size ?? null })
  }
  documents.sort((a, b) => byCodePoint(`${a.card_key}|${a.source}|${a.type}|${a.url ?? a.url_ref}`, `${b.card_key}|${b.source}|${b.type}|${b.url ?? b.url_ref}`))

  // ---- PDF-only leads: catalogue codes that no official product page and no DPG alias resolves (M2 leads, not items) ----
  const known = new Set((await q(`select brand, code_key from dpg_catalog.code`)).map((r) => `${r.brand}|${r.code_key}`))
  const leads = []
  const seenLead = new Set()
  for (const r of official.filter((x) => x.source === 'catalogue_pdf' && x.product_code)) {
    const k = `${r.brand}|${matchKey(r.product_code)}`
    if (known.has(k) || seenLead.has(k)) continue
    seenLead.add(k)
    leads.push({ schema: `${SCHEMA_VERSION}/pdf-lead`, key: key3(r.brand, r.market, r.product_code), brand: r.brand, market: r.market, code: r.product_code, catalogue: r.published_version, source_ref: r.canonical_url, name: r.name ?? null })
  }
  leads.sort((a, b) => byCodePoint(a.key, b.key))

  // ---- Quality queue: every in-scope Card, deterministic priority, nothing inferred ----
  const queue = items.map(queueEntry).filter(Boolean).sort((a, b) => a.priority - b.priority || byCodePoint(a.card_key, b.card_key))

  // ---- Write payload + manifest ----
  const files = { 'items.jsonl': items, 'images.jsonl': images, 'documents.jsonl': documents, 'pdf-only-leads.jsonl': leads, 'quality-queue.jsonl': queue }
  const manifestFiles = {}
  for (const [name, rows] of Object.entries(files)) { const text = jsonl(rows); writeFileSync(`${out}/${name}`, text); manifestFiles[name] = { rows: rows.length, bytes: Buffer.byteLength(text), sha256: sha256(text) } }
  const inScope = items.filter((i) => i.kind !== 'kitchen_out_of_scope')
  const readyCards = inScope.filter((i) => i.options.some((o) => o.ready))
  const count = (xs, f) => xs.reduce((m, x) => { const k = f(x); m[k] = (m[k] ?? 0) + 1; return m }, {})
  const manifest = {
    schema: `${SCHEMA_VERSION}/manifest`, built_from: 'local catalogue loaded by target/run-feasibility.mjs with the release/plans/test-ca-m1-catalogue DDL', captured: CAPTURED,
    baseline_definition: 'Card is ready when at least one non-held option satisfies sku_eligibility.data_ready: active, current, item/set, type assigned, name, a real (non-placeholder) manufacturer or DPG image, spec lines or dimensions, essential facts stated by the official page or the exactly matched DPG row. Parts (T10) and held/placeholder-only Cards are not ready.',
    counts: {
      cards_total: items.length, cards_in_scope: inScope.length, cards_out_of_scope_kitchen: items.length - inScope.length, options: items.reduce((n, i) => n + i.options.length, 0),
      cards_ready: readyCards.length, cards_not_ready: inScope.length - readyCards.length, earlier_estimate_not_ready: 238,
      not_ready_by_priority: count(queue.filter((e) => !e.ready), (e) => e.priority_label), not_ready_by_brand: count(queue.filter((e) => !e.ready), (e) => e.brand),
      blockers_by_reason: count(queue.flatMap((e) => (e.ready ? [] : e.blockers)), (b) => `${b.class}:${b.reason}`),
      images: images.length, images_by_source: count(images, (i) => i.source), documents: documents.length, pdf_only_leads: leads.length, pdf_only_leads_by_brand: count(leads, (l) => l.brand),
    },
    files: manifestFiles,
  }
  writeFileSync(`${out}/MANIFEST.json`, JSON.stringify(manifest, null, 2) + '\n')
  if (arg('public')) { mkdirSync(arg('public'), { recursive: true }); writeFileSync(`${arg('public')}/HANDOFF_MANIFEST.json`, JSON.stringify(manifest, null, 2) + '\n') }
  await c.end()
  console.log(JSON.stringify(manifest.counts, null, 2))
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.slice(2)).catch((e) => { console.error(e); process.exit(1) })
