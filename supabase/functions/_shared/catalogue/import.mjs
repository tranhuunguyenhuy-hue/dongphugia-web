// Project CA (#618): manufacturer-first bulk import into the TARGET catalogue (DDL: release/plans/test-ca-m1-catalogue).
// Manufacturer pages create the catalogue directly (no legacy row needed). Legacy DPG rows are only read: they are
// linked to an exact sku to reuse price and media and to keep URL/order references. Re-running the same input changes
// nothing; every change is logged with its before-image so the latest batch can be rolled back exactly.
import { createHash } from 'node:crypto'
import { byCodePoint, matchKey } from './codes.mjs'
import { LEGACY_TYPE_TO_48, officialType48 } from './taxonomy-48.mjs'
import { dimensionsOf, factsStatedIn, missingFacts } from './essentials.mjs'
import { SHARED_MIN, dpgTraits, expandDpgImage, manufacturerTraits, pickImage } from './media-policy.mjs'

const J = (v) => JSON.stringify(v ?? null)
// Comparable form of a column value: numbers, timestamps and JSON compare by value, not by driver representation.
function comparable(v) {
  if (v == null) return null
  if (v instanceof Date) return v.toISOString()
  if (typeof v === 'object') return JSON.stringify(v)
  const s = String(v)
  if (/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/.test(s) && !Number.isNaN(Date.parse(s))) return new Date(s).toISOString()
  if (/^-?\d+(\.\d+)?$/.test(s)) return String(Number(s))
  return s
}
const JSONB = new Set(['specs', 'claimants', 'detail'])
const toParam = (k, v) => (JSONB.has(k) ? J(v) : v)
const digest = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex')
const PLACEHOLDER = /#PARENT$/i
const AMBIGUOUS = /\([A-Z]{1,3}(\/[A-Z]{1,3})+\)/ // INAX "AL-2094V(EC/FC)": one code naming several options

async function log(c, batch, table, pk, op, before) {
  await c.query('insert into dpg_catalog.change_log(batch_id, table_name, row_pk, op, before) values ($1,$2,$3,$4,$5)', [batch, table, J(pk), op, before == null ? null : J(before)])
}

/** Insert or update one row found by `key`; only differing columns are written. Returns the row's primary key. */
async function upsert(c, batch, table, key, values, pkCols = ['id']) {
  const keyCols = Object.keys(key)
  const where = keyCols.map((k, i) => `${k} is not distinct from $${i + 1}`).join(' and ')
  const found = await c.query(`select * from dpg_catalog.${table} where ${where}`, Object.values(key))
  const all = { ...key, ...values }
  if (!found.rowCount) {
    const cols = Object.keys(all)
    const r = await c.query(`insert into dpg_catalog.${table}(${cols.join(',')}) values (${cols.map((_, i) => `$${i + 1}`).join(',')}) returning ${pkCols.join(',')}`, cols.map((k) => toParam(k, all[k])))
    const pk = r.rows[0]
    await log(c, batch, table, pk, 'insert', null)
    return pk
  }
  const row = found.rows[0]
  const changed = Object.keys(values).filter((k) => comparable(row[k]) !== comparable(values[k]))
  const pk = Object.fromEntries(pkCols.map((k) => [k, row[k]]))
  if (changed.length) {
    await log(c, batch, table, pk, 'update', Object.fromEntries(changed.map((k) => [k, row[k]])))
    const sets = changed.map((k, i) => `${k} = $${i + 1}`).join(', ')
    const pkWhere = pkCols.map((k, i) => `${k} = $${changed.length + i + 1}`).join(' and ')
    await c.query(`update dpg_catalog.${table} set ${sets} where ${pkWhere}`, [...changed.map((k) => toParam(k, values[k])), ...pkCols.map((k) => row[k])])
  }
  return pk
}

/**
 * Media rows are re-asserted by every import run; a selection made by selectMedia must survive it (only an exclusion overrides a selection).
 * Likewise a shared-banner exclusion (decided by the images stage, which sees how many products use a URL) must survive a plain candidate
 * assertion from a stage that cannot see that usage (the commercial image of the legacy merge): otherwise every re-run flips those rows
 * back and forth between the two stages.
 */
async function upsertMedia(c, batch, key, values) {
  const cur = (await c.query('select role, status, selection_reason from dpg_catalog.media where product_id is not distinct from $1 and sku_id is not distinct from $2 and url = $3', [key.product_id, key.sku_id, key.url])).rows[0]
  const keepSelected = cur?.status === 'selected' && values.status === 'candidate'
  const keepSharedBanner = cur?.status === 'excluded' && cur.selection_reason === 'shared_banner' && values.status === 'candidate'
  const keep = keepSelected ? { status: cur.status, selection_reason: cur.selection_reason } : keepSharedBanner ? { role: cur.role, status: cur.status, selection_reason: cur.selection_reason } : null
  return upsert(c, batch, 'media', key, keep ? { ...values, ...keep } : values)
}

async function exception(c, batch, kind, subject, detail) {
  const r = await c.query('insert into dpg_catalog.exception(kind, subject, detail) values ($1,$2,$3) on conflict (kind, subject) do nothing returning id', [kind, subject, J(detail)])
  if (r.rowCount) await log(c, batch, 'exception', { id: r.rows[0].id }, 'insert', null)
}

async function begin(c, label, input) {
  await c.query('begin')
  await c.query("select pg_advisory_xact_lock(hashtext('dpg_catalog.import'))") // one import at a time
  const b = await c.query('insert into dpg_catalog.import_batch(label, input_sha256) values ($1,$2) returning id', [label, digest(input)])
  return b.rows[0].id
}
async function finish(c, batch) {
  const n = (await c.query('select count(*)::int n from dpg_catalog.change_log where batch_id=$1', [batch])).rows[0].n
  if (!n) { await c.query('rollback'); return { batchId: null, changes: 0 } }
  await c.query('commit')
  return { batchId: batch, changes: n }
}

const kindOf = (rec, type48) => {
  if (type48 === 'OUT_OF_SCOPE_KITCHEN') return 'kitchen_out_of_scope'
  if (String(type48 ?? '').startsWith('T10')) return 'part'
  const code = rec.page_title_code || rec.product_code || ''
  if ((rec.brand === 'INAX' && code.includes('+')) || (rec.brand === 'TOTO' && code.includes('/')) || /\b(kèm|kết hợp)\b/i.test(rec.name ?? '')) return 'set'
  return 'item'
}

/** Import official product pages of one brand (a full-brand batch). */
export async function importOfficial(c, { brand, records, label = `official ${brand}` }) {
  const pages = records.filter((r) => r.brand === brand && r.source !== 'catalogue_pdf' && (r.product_code || r.page_title_code))
    .sort((a, b) => byCodePoint(a.canonical_url || a.url, b.canonical_url || b.url))
  const batch = await begin(c, label, pages.map((r) => [r.url, r.page_sha256]))
  try {
    // group pages by listing code: one listing code claimed by several pages is quarantined, never first-source-wins
    const byKey = new Map()
    for (const r of pages) {
      const key = matchKey(r.page_title_code || r.product_code)
      if (!byKey.has(key)) byKey.set(key, [])
      byKey.get(key).push(r)
    }
    const seenProducts = new Set()
    for (const [key, group] of [...byKey].sort(([a], [b]) => byCodePoint(a, b))) {
      const rec = group[0]
      const conflicted = group.length > 1
      const doc = await upsert(c, batch, 'source_document', { url: rec.canonical_url || rec.url, content_sha256: rec.page_sha256 }, { brand, market: rec.market, kind: 'product_page', authority: 'manufacturer', version: rec.parser })
      const type48 = officialType48(rec)
      const product = await upsert(c, batch, 'product', { brand, market: rec.market, product_key: rec.page_title_code || rec.product_code }, {
        official_title: rec.name ?? null, display_name: rec.name ?? null, type48, kind: kindOf(rec, type48), lifecycle: 'current', source_document_id: doc.id,
      })
      seenProducts.add(product.id)
      if (!type48) await exception(c, batch, 'unassigned_type', `${brand}:${key}`, { title: rec.name })
      if (conflicted) {
        await upsert(c, batch, 'code_conflict', { brand, market: rec.market, code_key: key }, { claimants: group.map((g) => g.canonical_url || g.url) }, ['brand', 'market', 'code_key'])
        await exception(c, batch, 'code_conflict', `${brand}:${key}`, { pages: group.map((g) => g.canonical_url || g.url) })
      }
      for (const img of rec.images ?? []) await upsertMedia(c, batch, { product_id: product.id, sku_id: null, url: img }, { source: 'manufacturer_site', rights: 'manufacturer_authorized', ...manufacturerTraits(img) })
      // sellable options: published finish codes, else the page's own code; a placeholder is never one
      const finishes = (rec.finishes ?? []).filter((f) => f.code && !PLACEHOLDER.test(f.code))
      const options = finishes.length
        ? finishes.map((f) => ({ code: f.code, label: f.label, msrp: f.list_price_vnd, promo: f.promo_price_vnd, image: f.image, isOption: true }))
        : PLACEHOLDER.test(rec.product_code || '') ? [] : [{ code: rec.product_code || rec.page_title_code, label: null, msrp: rec.list_price_vnd, promo: rec.promo_price_vnd, image: null, isOption: false }]
      if (!options.length) await exception(c, batch, 'placeholder_only', `${brand}:${key}`, { page: rec.canonical_url || rec.url })
      const missing = missingFacts(rec, type48)
      for (const o of options) {
        const ambiguous = AMBIGUOUS.test(o.code)
        const existing = await c.query('select s.id, s.product_id from dpg_catalog.code k join dpg_catalog.sku s on s.id=k.sku_id where k.brand=$1 and k.market=$2 and k.code_key=$3', [brand, rec.market, matchKey(o.code)])
        if (existing.rowCount && existing.rows[0].product_id !== product.id) {
          await exception(c, batch, 'code_conflict', `${brand}:${matchKey(o.code)}`, { claimed_by: [existing.rows[0].product_id, product.id] })
          continue
        }
        const skuValues = {
          option_label: o.label, is_option: o.isOption, specs: rec.specs ?? [], dimensions: dimensionsOf(rec), msrp_vnd: o.msrp ?? null, msrp_promo_vnd: o.promo ?? null,
          description_chars: rec.description_chars ?? 0, essential_missing: missing,
          status: conflicted || ambiguous ? 'held' : 'active',
        }
        const sku = existing.rowCount
          ? await upsert(c, batch, 'sku', { id: existing.rows[0].id }, skuValues)
          : await upsert(c, batch, 'sku', { product_id: product.id, brand, market: rec.market, mfr_code: o.code }, skuValues)
        if (ambiguous) await exception(c, batch, 'ambiguous_code', `${brand}:${matchKey(o.code)}`, { code: o.code })
        await upsert(c, batch, 'code', { brand, market: rec.market, code_key: matchKey(o.code) }, { sku_id: sku.id, raw_code: o.code, role: 'primary' })
        if (o.image) await upsertMedia(c, batch, { product_id: null, sku_id: sku.id, url: o.image }, { source: 'manufacturer_site', rights: 'manufacturer_authorized', ...manufacturerTraits(o.image, 'option') })
      }
      // the listing code resolves to the item when it has exactly one sellable code (e.g. MS885DW25 -> MS885DW25#XW)
      if (options.length === 1 && !options[0].isOption && rec.page_title_code && matchKey(rec.page_title_code) !== matchKey(options[0].code) && !conflicted) {
        const sku = (await c.query('select k.sku_id from dpg_catalog.code k where k.brand=$1 and k.market=$2 and k.code_key=$3', [brand, rec.market, matchKey(options[0].code)])).rows[0]
        const clash = await c.query('select sku_id from dpg_catalog.code where brand=$1 and market=$2 and code_key=$3', [brand, rec.market, matchKey(rec.page_title_code)])
        if (sku && (!clash.rowCount || clash.rows[0].sku_id === sku.sku_id)) await upsert(c, batch, 'code', { brand, market: rec.market, code_key: matchKey(rec.page_title_code) }, { sku_id: sku.sku_id, raw_code: rec.page_title_code, role: 'page_title' })
        else if (sku) await exception(c, batch, 'code_conflict', `${brand}:${matchKey(rec.page_title_code)}`, { alias_of: rec.product_code })
      }
    }
    // a full-brand batch flags previously imported items that are no longer on the official pages (not archived: CA-D02)
    const stale = await c.query(`select id, lifecycle from dpg_catalog.product where brand=$1 and lifecycle='current' and not (id = any($2::bigint[]))`, [brand, [...seenProducts]])
    for (const p of stale.rows) await upsert(c, batch, 'product', { id: p.id }, { lifecycle: 'not_seen' })
    return await finish(c, batch)
  } catch (e) { await c.query('rollback'); throw e }
}

/** DPG product_images export rows [legacy_product_id, '~'-relative url, type, sort, alt] -> images per legacy row (main first, then sort) and the set of products using each URL. */
function groupImages(images) {
  const byPid = new Map()
  const usedBy = new Map()
  for (const row of images ?? []) {
    const [pid, rel, type, sort] = row
    const url = expandDpgImage(rel)
    if (!byPid.has(pid)) byPid.set(pid, [])
    byPid.get(pid).push({ url, main: type === 'main', sort: Number(sort ?? 0) })
    if (!usedBy.has(url)) usedBy.set(url, new Set())
    usedBy.get(url).add(pid)
  }
  for (const list of byPid.values()) list.sort((a, b) => Number(b.main) - Number(a.main) || a.sort - b.sort || byCodePoint(a.url, b.url))
  return { byPid, usedBy }
}

/**
 * Imports the DPG gallery images of the trusted links ALREADY stored by linkLegacy (exact / adapter_rule), in slices by sku so one request stays short
 * (the Admin path); the result equals linkLegacy with `images`. `slice` = [part, parts].
 */
export async function importDpgImages(c, { images, sharedMin = SHARED_MIN, slice = [0, 1], label = 'dpg images' }) {
  const [part, parts] = slice
  if (!Number.isInteger(part) || !Number.isInteger(parts) || parts < 1 || part < 0 || part >= parts) throw new Error('SLICE_INVALID')
  const { byPid, usedBy } = groupImages(images)
  const batch = await begin(c, label, [images.length, sharedMin, part, parts])
  try {
    const links = (await c.query(`select l.sku_id, l.legacy_product_id from dpg_catalog.legacy_link l where l.match in ('exact', 'adapter_rule') order by l.sku_id, l.legacy_product_id`)).rows
    for (const l of links) {
      if (Number(l.sku_id) % parts !== part) continue
      for (const im of byPid.get(Number(l.legacy_product_id)) ?? []) {
        await upsertMedia(c, batch, { product_id: null, sku_id: l.sku_id, url: im.url }, { source: 'dpg_cdn', rights: 'dpg_existing', ...dpgTraits(im.url, usedBy.get(im.url)?.size ?? 1, sharedMin) })
      }
    }
    return await finish(c, batch)
  } catch (e) { await c.query('rollback'); throw e }
}

/**
 * Link legacy DPG rows (read-only export) to exact skus and reuse their price and media.
 * Tiers: exact (same code) · adapter_rule (documented manufacturer convention: INAX white "/BW1" on an item with no
 * colour options; TOTO code written without "#") · review (anything weaker: no price or media reuse).
 */
export async function linkLegacy(c, { legacy, commercial, specs = {}, images = null, sharedMin = SHARED_MIN, label = 'legacy commercial merge' }) {
  const com = new Map(commercial.map((r) => [r.id, r]))
  const rows = [...legacy].sort((a, b) => a.id - b.id)
  // DPG gallery images (read-only export rows [legacy_product_id, '~'-relative url, type, sort, alt]): grouped per legacy row; a URL used by
  // many distinct products is a shared banner. Without the export only the primary image of the commercial row is reused.
  const { byPid, usedBy } = groupImages(images)
  const batch = await begin(c, label, [rows.map((r) => [r.id, r.sku, r.pr, com.get(r.id)?.pu]), images ? [images.length, sharedMin] : null])
  try {
    const skuOf = async (brand, code) => (await c.query(`select s.id, s.status, k.role, p.id product_id, (select count(*) from dpg_catalog.sku x where x.product_id=p.id and x.is_option) options
      from dpg_catalog.code k join dpg_catalog.sku s on s.id=k.sku_id join dpg_catalog.product p on p.id=s.product_id where k.brand=$1 and k.market='VN' and k.code_key=$2`, [brand, matchKey(code)])).rows[0]
    const trusted = new Map()
    for (const r of rows) {
      const brand = String(r.b).toUpperCase()
      let hit = await skuOf(brand, r.sku); let match = 'exact'; let rule = 'same code'
      if (hit && hit.role === 'legacy_dpg') { // an alias this merge created earlier: keep the rule that created it (rerun-stable)
        match = 'adapter_rule'
        rule = brand === 'INAX' ? 'INAX white /BW1 on an item without colour options' : 'TOTO code written without #'
      }
      if (!hit && brand === 'INAX' && /\/BW1$/i.test(r.sku)) {
        const h = await skuOf(brand, r.sku.replace(/\/BW1$/i, ''))
        if (h && Number(h.options) === 0) { hit = h; match = 'adapter_rule'; rule = 'INAX white /BW1 on an item without colour options' }
      }
      if (!hit && brand === 'TOTO' && r.sku.includes('#') && !r.sku.includes('/')) {
        const h = await skuOf(brand, r.sku.replace('#', ''))
        if (h) { hit = h; match = 'adapter_rule'; rule = 'TOTO code written without #' }
      }
      if (!hit) continue
      if (hit.status !== 'active') match = 'review'
      await upsert(c, batch, 'legacy_link', { sku_id: hit.id, legacy_product_id: r.id }, { legacy_slug: com.get(r.id)?.slug ?? null, match, rule }, ['sku_id', 'legacy_product_id'])
      if (match === 'review') continue
      if (!trusted.has(hit.id)) trusted.set(hit.id, [])
      trusted.get(hit.id).push(r)
      if (match === 'adapter_rule') {
        const clash = await c.query(`select sku_id from dpg_catalog.code where brand=$1 and market='VN' and code_key=$2`, [brand, matchKey(r.sku)])
        if (!clash.rowCount) await upsert(c, batch, 'code', { brand, market: 'VN', code_key: matchKey(r.sku) }, { sku_id: hit.id, raw_code: r.sku, role: 'legacy_dpg' })
      }
    }
    const validPrice = new Set()
    const conflicted = new Set()
    for (const [skuId, legacyRows] of [...trusted].sort(([a], [b]) => a - b)) {
      const priced = legacyRows.filter((r) => r.pr != null && Number(r.pr) > 0)
      const distinct = new Set(priced.map((r) => Number(r.pr)))
      if (legacyRows.length > 1) await exception(c, batch, 'duplicate_legacy', `sku:${skuId}`, { legacy_ids: legacyRows.map((r) => r.id) })
      if (distinct.size > 1) { await exception(c, batch, 'price_conflict', `sku:${skuId}`, { prices: [...distinct] }); conflicted.add(skuId) }
      else if (priced.length) {
        validPrice.add(skuId)
        const r = priced.sort((a, b) => a.id - b.id)[0]
        const m = com.get(r.id) ?? {}
        const link = (await c.query('select match from dpg_catalog.legacy_link where sku_id=$1 and legacy_product_id=$2', [skuId, r.id])).rows[0]
        await upsert(c, batch, 'price', { sku_id: skuId }, {
          source: m.src === 'manual' ? 'dpg_manual' : 'dpg_hita', legacy_product_id: r.id, list_price: r.lp ?? null, sale_price: r.sp ?? null,
          price: r.pr, as_of: m.pu ?? null, basis: link.match, status: 'valid', invalidated_reason: null,
        }, ['sku_id'])
      }
      // essential facts the official page lacks, stated by the matched DPG row's specs: secondary, kept separate
      const sk = (await c.query('select essential_missing from dpg_catalog.sku where id=$1', [skuId])).rows[0]
      if (sk.essential_missing.length) {
        const stated = [...new Set(legacyRows.flatMap((r) => factsStatedIn(specs[r.id], sk.essential_missing)))].sort()
        await upsert(c, batch, 'sku', { id: skuId }, { essential_from_dpg: stated })
      }
      if (images) {
        for (const r of legacyRows) for (const im of byPid.get(r.id) ?? []) {
          await upsertMedia(c, batch, { product_id: null, sku_id: skuId, url: im.url }, { source: 'dpg_cdn', rights: 'dpg_existing', ...dpgTraits(im.url, usedBy.get(im.url)?.size ?? 1, sharedMin) })
        }
      } else {
        const img = legacyRows.map((r) => com.get(r.id)?.iu).find(Boolean)
        if (img) await upsertMedia(c, batch, { product_id: null, sku_id: skuId, url: img }, { source: 'dpg_cdn', rights: 'dpg_existing', ...dpgTraits(img) })
      }
    }
    // A price whose basis no longer holds must not survive: a later conflict, a link that is no longer trusted (held code, weaker match)
    // or a price removed upstream invalidates it (kept with the reason, never deleted; a later valid merge re-validates it). The legacy
    // export passed here is the FULL re-export: a partial one would invalidate the prices it does not mention.
    const stale = await c.query(`select sku_id from dpg_catalog.price where status = 'valid' and not (sku_id = any($1::bigint[])) order by sku_id`, [[...validPrice]])
    for (const r of stale.rows) {
      await upsert(c, batch, 'price', { sku_id: r.sku_id }, { status: 'invalidated', invalidated_reason: conflicted.has(r.sku_id) ? 'price_conflict' : 'no_trusted_legacy_price' }, ['sku_id'])
    }
    return await finish(c, batch)
  } catch (e) { await c.query('rollback'); throw e }
}

/**
 * Media selection (option C policy, see media-policy.mjs): one image per exact sku, chosen deterministically and logged with its before-image,
 * so a re-run changes nothing and the batch can be rolled back. Excluded rows (placeholder, shared banner, showroom) are never selected or deleted.
 */
export async function selectMedia(c, { label = 'media selection' } = {}) {
  const batch = await begin(c, label, 'select-media/1')
  try {
    const skus = (await c.query('select id, product_id, is_option from dpg_catalog.sku order by id')).rows
    const media = (await c.query(`select id, product_id, sku_id, url, source, rights, role, status, selection_reason from dpg_catalog.media where role in ('photo','option') order by id`)).rows
    const own = new Map(); const card = new Map()
    for (const m of media) {
      const t = m.sku_id != null ? own : card
      const k = m.sku_id != null ? m.sku_id : m.product_id
      if (!t.has(k)) t.set(k, [])
      t.get(k).push(m)
    }
    const usable = (m) => m.status !== 'excluded'
    for (const s of skus) {
      const ownRows = (own.get(s.id) ?? []).filter(usable)
      const cardRows = (card.get(s.product_id) ?? []).filter(usable)
      const pick = pickImage({ isOption: s.is_option }, ownRows, cardRows)
      let chosenId = pick?.row.id ?? null
      if (pick?.copy) { // the Card photo stands in for an option without its own image: a flagged sku-level row, listed for review as not finish-exact
        const pk = await upsert(c, batch, 'media', { product_id: null, sku_id: s.id, url: pick.row.url }, { source: pick.row.source, rights: pick.row.rights, role: 'photo', status: 'selected', selection_reason: pick.reason })
        chosenId = pk.id
      }
      // an option never selects or deselects the shared Card-level rows; a plain item may select its Card photo
      const scope = [...ownRows, ...(s.is_option ? [] : cardRows)]
      for (const m of scope) {
        if (m.id === chosenId) {
          if (!pick.copy) await upsert(c, batch, 'media', { id: m.id }, { status: 'selected', selection_reason: pick.reason })
        } else if (m.status === 'selected') await upsert(c, batch, 'media', { id: m.id }, { status: 'candidate', selection_reason: null })
      }
    }
    return await finish(c, batch)
  } catch (e) { await c.query('rollback'); throw e }
}

const PK = { product: ['id'], sku: ['id'], code: ['id'], media: ['id'], exception: ['id'], source_document: ['id'], legacy_link: ['sku_id', 'legacy_product_id'], price: ['sku_id'], code_conflict: ['brand', 'market', 'code_key'] }
const UNDO_INSERT_ORDER = ['price', 'legacy_link', 'media', 'code', 'sku', 'exception', 'code_conflict', 'product', 'source_document']

/** Roll back the most recent applied batch exactly (inserts removed, updates restored). Older batches: refused (LIFO). */
export async function rollbackBatch(c, batchId) {
  await c.query('begin')
  try {
    await c.query("select pg_advisory_xact_lock(hashtext('dpg_catalog.import'))")
    const latest = (await c.query(`select max(id) id from dpg_catalog.import_batch where state='applied'`)).rows[0].id
    if (String(latest) !== String(batchId)) throw new Error(`only the latest applied batch can be rolled back (latest ${latest})`)
    const updates = (await c.query(`select table_name, row_pk, before from dpg_catalog.change_log where batch_id=$1 and op='update' order by id desc`, [batchId])).rows
    for (const u of updates) {
      const cols = Object.keys(u.before)
      const pkCols = PK[u.table_name]
      const vals = cols.map((k) => toParam(k, u.before[k]))
      await c.query(`update dpg_catalog.${u.table_name} set ${cols.map((k, i) => `${k} = $${i + 1}`).join(', ')} where ${pkCols.map((k, i) => `${k} = $${cols.length + i + 1}`).join(' and ')}`, [...vals, ...pkCols.map((k) => u.row_pk[k])])
    }
    for (const t of UNDO_INSERT_ORDER) {
      const pks = (await c.query(`select row_pk from dpg_catalog.change_log where batch_id=$1 and op='insert' and table_name=$2 order by id desc`, [batchId, t])).rows.map((r) => r.row_pk)
      for (const pk of pks) await c.query(`delete from dpg_catalog.${t} where ${PK[t].map((k, i) => `${k} = $${i + 1}`).join(' and ')}`, PK[t].map((k) => pk[k]))
    }
    await c.query(`update dpg_catalog.import_batch set state='rolled_back' where id=$1`, [batchId])
    await c.query('commit')
  } catch (e) { await c.query('rollback'); throw e }
}

export { LEGACY_TYPE_TO_48 }
