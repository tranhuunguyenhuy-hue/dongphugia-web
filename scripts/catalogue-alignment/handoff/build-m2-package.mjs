#!/usr/bin/env node
// Project CA (#618) M2.6: builds the PRIVATE dpg-ca-patches/1 package from the pinned Codex producer commits (read-only archive clone) against the exact-key universe of the TEST catalogue
// (its local replica, loopback only). Nothing is written to the archive; nothing private is committed. Output: a gzip package, a report (counts, never row content) and a private
// exceptions ledger (every row that was NOT written and why). Pilot patches (a representative subset of both brands, multi-option included) come first, then the bulk patches.
//   node build-m2-package.mjs --archive /path/to/clone --pin-01 <sha> --pin-02 <sha> --pg postgresql://postgres@127.0.0.1:55433/replica --out <dir>
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import pg from 'pg'
import sharp from 'sharp'
import { PATCH_PACKAGE_SCHEMA } from '../target/m2-upload.mjs'
import { editorialRow, galleryRow, heroRows, judgeFact, provenanceOf } from './m2-package.mjs'

const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined }
const REPO = 'dongphugia-governance-archive'
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex')

export function makeArchive(clone) {
  const git = (args) => execFileSync('git', ['-C', clone, ...args], { maxBuffer: 1 << 29 })
  return {
    blob: (commit, path) => { try { return git(['cat-file', 'blob', `${commit}:${path}`]) } catch { return null } },
    jsonl: (commit, path) => { const b = (() => { try { return git(['cat-file', 'blob', `${commit}:${path}`]) } catch { return null } })(); return b ? b.toString('utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [] },
  }
}

const keyParts = (k) => { const [brand, market, ...rest] = String(k).split('|'); return { brand, market, code: rest.join('|') } }

async function universe(client) {
  const skus = new Map(), cards = new Map(), stored = new Map()
  for (const r of (await client.query(`select s.id sku_id, s.brand, s.market, s.mfr_code, p.id product_id, p.product_key, p.type48, p.kind from dpg_catalog.sku s join dpg_catalog.product p on p.id = s.product_id`)).rows) {
    skus.set(`${r.brand}|${r.market}|${r.mfr_code}`, r)
    const ck = `${r.brand}|${r.market}|${r.product_key}`
    if (!cards.has(ck)) cards.set(ck, { ...r, options: [] })
    cards.get(ck).options.push(r.mfr_code)
  }
  for (const r of (await client.query(`select v.sku_id, v.attribute_key, v.state, v.value_text, v.value_num, v.value_json from dpg_catalog.attribute_value v where v.source = 'official_page' and v.sku_id is not null`)).rows) stored.set(`${r.sku_id}|${r.attribute_key}`, r)
  return { skus, cards, stored }
}

export async function build({ archive, pins, client, log = () => {} }) {
  const A = archive
  const [p1, p2] = pins
  const U = await universe(client)
  const exceptions = []
  const note = (kind, key, reason, extra = {}) => exceptions.push({ kind, key, reason, ...extra })
  const evidence = new Map()
  for (const r of [...A.jsonl(p1, 'ca-e01/m2-01/evidence.jsonl'), ...A.jsonl(p2, 'ca-e01/m2-02/evidence.jsonl')]) evidence.set(r.evidence_id, r)

  // ---- facts -> attribute_value (official_page, verified by the importer's own parsers; existing stored values are never overwritten)
  const factRows = []; const factCount = {}
  const bump = (o, k) => { o[k] = (o[k] ?? 0) + 1 }
  const allFacts = [...A.jsonl(p1, 'ca-e01/m2-01/option-facts.jsonl'), ...A.jsonl(p2, 'ca-e01/m2-02/option-facts.jsonl')]
  for (const f of allFacts) {
    const sku = U.skus.get(f.option_key)
    if (!sku) { bump(factCount, 'key_not_resolved'); note('fact', f.option_key, 'key_not_resolved', { field: f.field }); continue }
    const attr = (await import('./m2-package.mjs')).FIELD_TO_ATTRIBUTE[f.field]
    const ev = (f.evidence_ids ?? []).map((id) => evidence.get(id)).filter(Boolean)
    const j = judgeFact(f, ev, { brand: sku.brand, mfr_code: sku.mfr_code, type48: sku.type48 }, attr ? U.stored.get(`${sku.sku_id}|${attr}`) : null)
    bump(factCount, j.verdict)
    if (j.verdict === 'new_verified') {
      const e = ev.find((x) => !/^tiêu đề/i.test(x.field_label)) ?? ev[0]
      factRows.push({ key: { brand: sku.brand, market: sku.market, mfr_code: sku.mfr_code, attribute_key: j.attribute_key, source: 'official_page' },
        payload: { ...j.payload, state: 'known', evidence: { ...(j.payload.evidence ?? {}), url: e?.url, quote: e?.quote, evidence_id: e?.evidence_id, page_sha256: e?.sha256, codex_batch: 'm2', codex_field: f.field, verification: 'importer_reparsed_the_quote' } } })
    } else if (['differs_from_stored', 'importer_value_differs', 'unverified_by_importer_parser'].includes(j.verdict)) note('fact', f.option_key, j.verdict, { field: f.field })
    else if (['status_unknown', 'status_conflict', 'status_hold_identity_or_type', 'status_review_against_e01'].includes(j.verdict)) note('fact', f.option_key, j.verdict, { field: f.field })
  }

  // ---- editorial -> content (m2-02 replaces the m2-01 proposal of the same Card)
  const editorial = new Map()
  for (const e of A.jsonl(p1, 'ca-e01/m2-01/editorial-vi.jsonl')) editorial.set(e.card_key, { ...e, batch: 'm2-01' })
  for (const e of A.jsonl(p2, 'ca-e01/m2-02/editorial-vi.jsonl')) editorial.set(e.card_key, { ...e, batch: 'm2-02', replaces: editorial.has(e.card_key) })
  const dup = new Map(); for (const e of editorial.values()) dup.set(e.long_description, (dup.get(e.long_description) ?? 0) + 1)
  const e01 = new Map()
  for (const r of A.jsonl(p1, 'ca-e01/m2-01/e01-inheritance.jsonl')) { const c = U.skus.get(r.key); if (c) { const ck = `${c.brand}|${c.market}|${c.product_key}`; e01.set(ck, [...(e01.get(ck) ?? []), r.id]) } }
  const contentRows = []; const contentCount = { approved: 0, draft: 0 }; const contentFailures = {}
  for (const e of editorial.values()) {
    const card = U.cards.get(e.card_key)
    if (!card) { note('content', e.card_key, 'key_not_resolved'); continue }
    const quotes = [...new Set([...(e.evidence_ids ?? []), ...((e.features ?? []).flatMap((f) => f.evidence_ids ?? []))])].map((id) => evidence.get(id)?.quote).filter(Boolean)
    const r = editorialRow(e, { productKey: card.product_key, quotes, duplicates: dup.get(e.long_description), evidenceNote: { codex_batch: e.batch, evidence_ids: e.evidence_ids ?? [], e01_proposal_ids: e01.get(e.card_key) ?? [], archive_pin: e.batch === 'm2-02' ? p2 : p1, ...(e.replaces ? { replaces: 'm2-01' } : {}) } })
    contentRows.push({ key: { brand: card.brand, market: card.market, product_key: card.product_key }, payload: r.payload, brand: card.brand, approved: r.approved })
    contentCount[r.approved ? 'approved' : 'draft'] += 1
    for (const f of r.failures) { bump(contentFailures, f); note('content', e.card_key, f) }
  }

  // ---- media: hero masters and 4:5 derivatives (pixels re-measured here), verified gallery images
  const heroPilot = new Map() // master sha256 -> pilot row (pixel source)
  const batches = new Set(A.jsonl(p1, 'ca-e01/m2-01/listing-4x5.jsonl').map((l) => l.master_path.split('/')[0]))
  for (const b of batches) for (const r of A.jsonl(p2, `ca-e01/${b}/hero-pilot.jsonl`)) for (const h of [r.output_sha256, r.master_sha256, r.sha256]) if (h) heroPilot.set(h, r)
  const mediaMasters = []; const mediaDerivatives = []; const mediaCount = { rows_verified: 0, selected_hero: 0, candidate_without_grade: 0 }
  for (const l of A.jsonl(p1, 'ca-e01/m2-01/listing-4x5.jsonl')) {
    const sku = U.skus.get(l.option_key)
    if (!sku) { note('media', l.option_key, 'key_not_resolved'); continue }
    const derivative = A.blob(p1, `ca-e01/m2-01/${l.asset_path}`)
    const masterBlob = A.blob(p1, `ca-e01/${l.master_path}`) ?? A.blob(p2, `ca-e01/${l.master_path}`)
    if (!derivative || !masterBlob) { note('media', l.option_key, 'asset_missing'); continue }
    const dm = await sharp(derivative).metadata()
    const { data, info } = await sharp(derivative).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    let minX = info.width, minY = info.height, maxX = -1, maxY = -1
    for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) if (data[(y * info.width + x) * 4 + 3] > 0) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y }
    const a = (x, y) => data[(y * info.width + x) * 4 + 3]
    const W = info.width, H = info.height
    const inset = l.inset_ratio ?? 0.05
    const pixels = { width: dm.width, height: dm.height, alpha: dm.hasAlpha === true, bounds: [minX, minY, maxX + 1, maxY + 1], corners_transparent: [a(0, 0), a(W - 1, 0), a(0, H - 1), a(W - 1, H - 1)].every((v) => v === 0),
      inset_ok: minX >= W * inset - 1 && minY >= H * inset - 1 && maxX + 1 <= W * (1 - inset) + 1 && maxY + 1 <= H * (1 - inset) + 1, sha256: sha256(derivative) }
    const mm = await sharp(masterBlob).metadata()
    const pilot = heroPilot.get(l.master_sha256)
    const pin = A.blob(p1, `ca-e01/${l.master_path}`) ? p1 : p2
    const master = { sha256: sha256(masterBlob), width: mm.width, height: mm.height, bytes: masterBlob.length, url: `archive://${REPO}@${pin}/ca-e01/${l.master_path}`, storage_ref: `archive:${REPO}@${pin}:ca-e01/${l.master_path}` }
    const h = heroRows(l, { master, derivativeRef: { url: `archive://${REPO}@${p1}/ca-e01/m2-01/${l.asset_path}`, storage_ref: `archive:${REPO}@${p1}:ca-e01/m2-01/${l.asset_path}` }, derivativeBytes: derivative.length, pixels, provenance: pilot ? provenanceOf(pilot.pixel_source_url ?? pilot.source_url ?? pilot.url) : null })
    if (h.failures.length) { for (const f of h.failures) note('media', l.option_key, f); continue }
    const key = { brand: sku.brand, market: sku.market, mfr_code: sku.mfr_code }
    mediaMasters.push({ key, payload: h.rows[0].payload }); mediaDerivatives.push({ key, payload: h.rows[1].payload })
    mediaCount.rows_verified += 1
    if (h.rows[1].payload.status === 'selected') mediaCount.selected_hero += 1; else { mediaCount.candidate_without_grade += 1; note('media', l.option_key, h.rows[1].payload.selection_reason) }
  }
  const gallery = []
  for (const [pin, dir] of [[p1, 'm2-01'], [p2, 'm2-02']]) for (const g of A.jsonl(pin, `ca-e01/${dir}/gallery-verified.jsonl`)) {
    const sku = U.skus.get(g.option_key); const blob = A.blob(pin, `ca-e01/${dir}/${g.asset_path}`)
    if (!sku || !blob) { note('gallery', g.option_key, !sku ? 'key_not_resolved' : 'asset_missing'); continue }
    if (sha256(blob) !== g.sha256) { note('gallery', g.option_key, 'asset_hash_differs'); continue }
    const m = await sharp(blob).metadata()
    gallery.push({ key: { brand: sku.brand, market: sku.market, mfr_code: sku.mfr_code }, payload: galleryRow(g, { storageRef: `archive:${REPO}@${pin}:ca-e01/${dir}/${g.asset_path}`, bytes: blob.length, width: m.width, height: m.height }) })
  }

  // ---- pilot: a representative subset of both brands (multi-option Cards included), then the bulk patches
  const heroOptions = new Map() // card key -> options with a selected hero
  for (const d of mediaDerivatives) if (d.payload.status === 'selected') { const c = U.skus.get(`${d.key.brand}|${d.key.market}|${d.key.mfr_code}`); const ck = `${c.brand}|${c.market}|${c.product_key}`; heroOptions.set(ck, (heroOptions.get(ck) ?? 0) + 1) }
  const pilotCards = []
  for (const brand of ['TOTO', 'INAX']) {
    const candidates = contentRows.filter((c) => c.brand === brand).map((c) => ({ ck: `${c.key.brand}|${c.key.market}|${c.key.product_key}`, approved: c.approved })).map((c) => ({ ...c, opts: U.cards.get(c.ck).options.length, heroes: heroOptions.get(c.ck) ?? 0 }))
    const pick = (f, n) => candidates.filter(f).sort((x, y) => x.ck.localeCompare(y.ck)).slice(0, n)
    pilotCards.push(...pick((c) => c.opts > 1 && c.heroes === c.opts, 2), ...pick((c) => c.opts === 1 && c.approved && c.heroes === 1, 2), ...pick((c) => c.opts === 1 && !c.approved, 1))
  }
  const pilotSet = new Set(pilotCards.map((c) => c.ck))
  const cardOfSku = (key) => { const s = U.skus.get(`${key.brand}|${key.market}|${key.mfr_code}`); return `${s.brand}|${s.market}|${s.product_key}` }
  const inPilot = { fact: (r) => pilotSet.has(cardOfSku(r.key)), content: (r) => pilotSet.has(`${r.key.brand}|${r.key.market}|${r.key.product_key}`), media: (r) => pilotSet.has(cardOfSku(r.key)) }
  const strip = (rows) => rows.map(({ key, payload }) => ({ key, payload }))
  const patch = (kind, label, version, rows) => rows.length ? [{ kind, producer: 'codex', version, label, rows: strip(rows) }] : []
  const V = 'm2/1'
  const patches = [
    ...patch('attribute_value', 'pilot-facts', V, factRows.filter(inPilot.fact)), ...patch('content', 'pilot-content', V, contentRows.filter(inPilot.content)),
    ...patch('media_meta', 'pilot-media-masters', V, [...mediaMasters, ...gallery].filter(inPilot.media)), ...patch('media_meta', 'pilot-media-derivatives', V, mediaDerivatives.filter(inPilot.media)),
    ...patch('attribute_value', 'bulk-facts', V, factRows), ...patch('content', 'bulk-content', V, contentRows),
    ...patch('media_meta', 'bulk-media-masters', V, [...mediaMasters, ...gallery]), ...patch('media_meta', 'bulk-media-derivatives', V, mediaDerivatives),
  ]
  const pkg = { schema: PATCH_PACKAGE_SCHEMA, patches }
  const report = {
    pins, archive_repository: REPO, facts: factCount, content: { ...contentCount, failures: contentFailures }, media: { ...mediaCount, gallery_rows: gallery.length, masters: mediaMasters.length },
    pilot: { cards: pilotCards.length, by_brand: pilotCards.reduce((a, c) => { bump(a, c.ck.split('|')[0]); return a }, {}) },
    patches: patches.map((p) => ({ label: p.label, kind: p.kind, rows: p.rows.length })), exceptions: exceptions.length,
  }
  return { pkg, report, exceptions, pilotCards }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const url = arg('pg')
  if (!url || !['localhost', '127.0.0.1', '::1'].includes(new URL(url).hostname)) { console.error('REPLICA_MUST_BE_LOOPBACK'); process.exit(2) }
  const client = new pg.Client({ connectionString: url }); await client.connect()
  try {
    const { pkg, report, exceptions } = await build({ archive: makeArchive(arg('archive')), pins: [arg('pin-01'), arg('pin-02')], client })
    const out = arg('out'); mkdirSync(out, { recursive: true })
    const gz = gzipSync(JSON.stringify(pkg), { level: 9 })
    writeFileSync(`${out}/dpg-ca-m2-patches.json.gz`, gz)
    writeFileSync(`${out}/exceptions.jsonl`, exceptions.map((e) => JSON.stringify(e)).join('\n') + '\n')
    const full = { ...report, package: { file: 'dpg-ca-m2-patches.json.gz', bytes: gz.length, sha256: sha256(gz) } }
    writeFileSync(`${out}/report.json`, JSON.stringify(full, null, 2))
    console.log(JSON.stringify(full))
  } finally { await client.end() }
}
