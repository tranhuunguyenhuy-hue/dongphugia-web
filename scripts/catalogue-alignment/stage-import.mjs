// Project CA (#618): idempotent, non-destructive import of parsed manufacturer evidence into the CANDIDATE schema
// (candidate-schema.sql), plus legacy linking and batch rollback. Validation harness only; it is never pointed at
// TEST or Production by this repository. Every write is recorded in change_log so a batch can be rolled back exactly.
import { createHash } from 'node:crypto'
import { matchKey } from './html.mjs'

const json = (v) => JSON.stringify(v ?? null)
export const inputDigest = (records) => createHash('sha256').update(JSON.stringify(records)).digest('hex')

async function log(c, batchId, table, rowId, op, before, after) {
  await c.query('insert into ca_candidate.change_log(batch_id, table_name, row_id, op, before, after) values ($1,$2,$3,$4,$5,$6)', [batchId, table, rowId, op, before == null ? null : json(before), after == null ? null : json(after)])
}

async function exception(c, batchId, kind, subject, detail) {
  const r = await c.query(`insert into ca_candidate.exceptions(batch_id, kind, subject, detail) values ($1,$2,$3,$4)
    on conflict (kind, subject) do nothing returning id`, [batchId, kind, subject, json(detail)])
  if (r.rowCount) await log(c, batchId, 'exceptions', r.rows[0].id, 'insert', null, { kind, subject })
}

async function upsertDocument(c, batchId, brandId, rec) {
  const found = await c.query('select id from ca_candidate.source_documents where url=$1 and content_sha256=$2', [rec.url, rec.page_sha256])
  if (found.rowCount) return found.rows[0].id
  const r = await c.query(`insert into ca_candidate.source_documents(brand_id, market, kind, authority, url, language, published_version, content_sha256, captured_at)
    values ($1,$2,'product_page','manufacturer',$3,'vi',$4,$5,$6) returning id`, [brandId, rec.market, rec.url, rec.published_version ?? null, rec.page_sha256, rec.captured_at ?? '2026-12-01T00:00:00Z'])
  await log(c, batchId, 'source_documents', r.rows[0].id, 'insert', null, { url: rec.url })
  return r.rows[0].id
}

async function upsertRecord(c, batchId, docId, rawCode, rawName, payload, parser) {
  const found = await c.query('select id from ca_candidate.source_records where document_id=$1 and raw_code=$2', [docId, rawCode])
  if (found.rowCount) return found.rows[0].id
  const r = await c.query(`insert into ca_candidate.source_records(document_id, raw_code, raw_name, raw_payload, parser_version) values ($1,$2,$3,$4,$5) returning id`, [docId, rawCode, rawName, json(payload), parser])
  await log(c, batchId, 'source_records', r.rows[0].id, 'insert', null, { raw_code: rawCode })
  return r.rows[0].id
}

async function itemByCode(c, brandId, market, code) {
  const r = await c.query('select item_id from ca_candidate.mfr_item_codes where brand_id=$1 and market=$2 and code_key=$3', [brandId, market, matchKey(code)])
  return r.rowCount ? r.rows[0].item_id : null
}

async function addCode(c, batchId, itemId, brandId, market, raw, role, evidenceId) {
  const existing = await itemByCode(c, brandId, market, raw)
  if (existing === itemId) return
  if (existing != null) {
    await exception(c, batchId, 'code_conflict', `${market}:${matchKey(raw)}`, { raw_code: raw, existing_item: existing, new_item: itemId, role })
    return
  }
  const r = await c.query(`insert into ca_candidate.mfr_item_codes(item_id, brand_id, market, raw_code, code_key, role, evidence_id) values ($1,$2,$3,$4,$5,$6,$7) returning id`,
    [itemId, brandId, market, raw, matchKey(raw), role, evidenceId])
  await log(c, batchId, 'mfr_item_codes', r.rows[0].id, 'insert', null, { raw_code: raw, role })
}

async function ensureItem(c, batchId, brandId, market, code, kind, name, evidenceId) {
  const found = await c.query('select item_id, role from ca_candidate.mfr_item_codes where brand_id=$1 and market=$2 and code_key=$3', [brandId, market, matchKey(code)])
  if (found.rowCount && found.rows[0].role === 'primary') return found.rows[0].item_id // same item seen again (another source)
  if (found.rowCount) {
    // The code is already an alternate code of ANOTHER item (e.g. two official pages for one model): never merge.
    await exception(c, batchId, 'code_conflict', `${market}:${matchKey(code)}`, { raw_code: code, existing_item: found.rows[0].item_id, role: found.rows[0].role })
    return null
  }
  const r = await c.query(`insert into ca_candidate.mfr_items(brand_id, market, primary_code, item_kind, official_name, first_evidence_id) values ($1,$2,$3,$4,$5,$6) returning id`,
    [brandId, market, code, kind, name, evidenceId])
  const id = r.rows[0].id
  await log(c, batchId, 'mfr_items', id, 'insert', null, { primary_code: code, item_kind: kind })
  await addCode(c, batchId, id, brandId, market, code, 'primary', evidenceId)
  return id
}

async function relate(c, batchId, fromId, toId, relation, status, evidenceId, componentRole = null) {
  const r = await c.query(`insert into ca_candidate.mfr_item_relations(from_item_id, to_item_id, relation, status, evidence_id, component_role)
    values ($1,$2,$3,$4,$5,$6) on conflict (from_item_id, to_item_id, relation) do nothing returning id`, [fromId, toId, relation, status, evidenceId, componentRole])
  if (r.rowCount) await log(c, batchId, 'mfr_item_relations', r.rows[0].id, 'insert', null, { relation, status })
}

/** Component codes the manufacturer itself names for a combination: only codes that also appear in the official
 *  name/spec text count as stated composition; the code's punctuation alone is never enough. */
export function statedComponents(rec) {
  const code = rec.page_title_code || rec.product_code || ''
  const sep = rec.brand === 'INAX' ? '+' : '/'
  if (!code.includes(sep)) return []
  // The full combination code repeated in the title is not independent evidence for any one component.
  const prose = [rec.name, ...(rec.specs ?? []).flat(), ...(rec.features ?? [])].filter(Boolean).join(' \n ').toUpperCase().split(code.toUpperCase()).join(' ')
  return code.split(sep).map((p) => p.replace(/#.*$/, '').trim()).filter((p) => p && prose.includes(p.toUpperCase()))
}

/**
 * Import parsed official records for one brand. Returns { batchId, changes }. Re-importing the same records is a
 * no-op (changes = 0) and creates no batch.
 */
export async function importOfficial(c, { brandId, label, records }) {
  const digest = inputDigest(records)
  await c.query('begin')
  try {
    const b = await c.query('insert into ca_candidate.import_batches(label, input_sha256) values ($1,$2) returning id', [label, digest])
    const batchId = b.rows[0].id
    // Sorted input and two passes (items first, relations second) make the result independent of input order.
    const sorted = [...records].sort((a, x) => String(a.canonical_url || a.url).localeCompare(String(x.canonical_url || x.url)))
    const pending = []
    for (const rec of sorted) {
      const raw = rec.product_code || rec.page_title_code
      if (!raw) { await exception(c, batchId, 'ambiguous_code', rec.url, { reason: 'page without a manufacturer code' }); continue }
      const docId = await upsertDocument(c, batchId, brandId, rec)
      const payload = { page_title_code: rec.page_title_code ?? null, list_price_vnd: rec.list_price_vnd ?? null, promo_price_vnd: rec.promo_price_vnd ?? null, specs: rec.specs ?? [] }
      const evId = await upsertRecord(c, batchId, docId, raw, rec.name ?? null, payload, rec.parser)
      const isSet = (rec.brand === 'INAX' && raw.includes('+')) || (rec.brand === 'TOTO' && (rec.page_title_code ?? '').includes('/'))
      const parentKind = /#PARENT$/i.test(raw) ? 'unknown' : isSet ? 'set' : 'item'
      const itemId = await ensureItem(c, batchId, brandId, rec.market, raw, parentKind, rec.name ?? null, evId)
      if (itemId == null) continue // code conflict recorded for review
      if (rec.page_title_code && rec.page_title_code !== raw) await addCode(c, batchId, itemId, brandId, rec.market, rec.page_title_code, 'page_title', evId)
      for (const f of rec.finishes ?? []) {
        if (!f.code || /#PARENT$/i.test(f.code) || matchKey(f.code) === matchKey(raw)) continue
        const fEv = await upsertRecord(c, batchId, docId, f.code, f.label ?? null, { list_price_vnd: f.list_price_vnd ?? null, finish_label: f.label ?? null }, rec.parser)
        const fId = await ensureItem(c, batchId, brandId, rec.market, f.code, 'finish_variant', rec.name ?? null, fEv)
        if (fId == null) continue
        await relate(c, batchId, fId, itemId, 'finish_variant_of', 'verified', fEv)
      }
      pending.push({ rec, raw, itemId, evId })
    }
    for (const { rec, raw, itemId, evId } of pending) {
      for (const comp of statedComponents(rec)) {
        const compId = await itemByCode(c, brandId, rec.market, comp)
        if (compId == null) { await exception(c, batchId, 'missing_from_source', `${rec.market}:${matchKey(comp)}`, { named_by: raw }); continue }
        await relate(c, batchId, itemId, compId, 'contains', 'candidate', evId)
      }
    }
    const changes = (await c.query('select count(*)::int n from ca_candidate.change_log where batch_id=$1', [batchId])).rows[0].n
    if (changes === 0) { await c.query('rollback'); return { batchId: null, changes: 0 } }
    await c.query('commit')
    return { batchId, changes }
  } catch (e) {
    await c.query('rollback')
    throw e
  }
}

/** Link legacy DPG rows to manufacturer items by EXACT code only; every weaker match is a candidate link. */
export async function linkLegacy(c, { label, rows }) {
  await c.query('begin')
  try {
    const b = await c.query('insert into ca_candidate.import_batches(label, input_sha256) values ($1,$2) returning id', [label, inputDigest(rows)])
    const batchId = b.rows[0].id
    const seen = new Map()
    for (const row of [...rows].sort((a, b) => a.id - b.id)) {
      const p = await c.query('select brand_id from ca_candidate.products where id=$1', [row.id])
      if (!p.rowCount) continue
      const brandId = p.rows[0].brand_id
      let itemId = await itemByCode(c, brandId, 'VN', row.sku)
      let rule = 'exact_official_code'
      const conflict = await c.query(`select 1 from ca_candidate.exceptions where kind='code_conflict' and subject=$1 and state='open'`, [`VN:${matchKey(row.sku)}`])
      if (itemId != null && conflict.rowCount) rule = 'conflict_multiple_official' // a conflicting code never yields a verified link
      if (itemId == null && row.candidate_code) { itemId = await itemByCode(c, brandId, 'VN', row.candidate_code); rule = row.candidate_rule }
      if (itemId == null) continue
      if (rule === 'exact_official_code' && seen.has(itemId)) {
        // Stable subject (the manufacturer code), never an internal id, so a rebuild yields the same exception.
        const code = (await c.query('select market, primary_code from ca_candidate.mfr_items where id=$1', [itemId])).rows[0]
        await exception(c, batchId, 'duplicate_candidate', `${code.market}:${matchKey(code.primary_code)}`, { legacy_ids: [seen.get(itemId), row.id] })
        rule = 'duplicate_candidate'
      }
      const status = rule === 'exact_official_code' ? 'verified' : 'candidate'
      if (status === 'verified') seen.set(itemId, row.id)
      const r = await c.query(`insert into ca_candidate.product_mfr_links(product_id, item_id, status, match_rule) values ($1,$2,$3,$4)
        on conflict (product_id, item_id) do nothing returning id`, [row.id, itemId, status, rule])
      if (r.rowCount) await log(c, batchId, 'product_mfr_links', r.rows[0].id, 'insert', null, { product_id: row.id, item_id: itemId, status })
    }
    const changes = (await c.query('select count(*)::int n from ca_candidate.change_log where batch_id=$1', [batchId])).rows[0].n
    if (changes === 0) { await c.query('rollback'); return { batchId: null, changes: 0 } }
    await c.query('commit')
    return { batchId, changes }
  } catch (e) {
    await c.query('rollback')
    throw e
  }
}

const ROLLBACK_ORDER = ['product_mfr_links', 'exceptions', 'mfr_item_relations', 'mfr_item_codes', 'mfr_items', 'source_records', 'source_documents']

/** Undo exactly the rows a batch inserted (newest first, dependency-safe). Rows from other batches are untouched. */
export async function rollbackBatch(c, batchId) {
  await c.query('begin')
  try {
    const state = await c.query('select state from ca_candidate.import_batches where id=$1 for update', [batchId])
    if (!state.rowCount || state.rows[0].state !== 'applied') throw new Error(`batch ${batchId} is not applied`)
    for (const t of ROLLBACK_ORDER) {
      const ids = (await c.query(`select row_id from ca_candidate.change_log where batch_id=$1 and table_name=$2 and op='insert' order by id desc`, [batchId, t])).rows.map((r) => r.row_id)
      if (ids.length) await c.query(`delete from ca_candidate.${t} where id = any($1::bigint[])`, [ids])
    }
    await c.query(`update ca_candidate.import_batches set state='rolled_back' where id=$1`, [batchId])
    await c.query('commit')
  } catch (e) {
    await c.query('rollback')
    throw e
  }
}
