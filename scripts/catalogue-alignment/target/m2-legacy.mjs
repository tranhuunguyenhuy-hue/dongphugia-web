// Project CA (#618) M2.2: the DPG legacy gap fill on TEST. Where the manufacturer's own page does not state an essential value (e.g. INAX pages carry no rough-in
// distance) the legacy DPG catalogue sometimes does. The agent exports ONLY the dictionary-relevant (label, value) lines of the products that still have a gap (read-only,
// a few hundred short lines), pins them by sha256, and this operation runs the SAME deterministic extractors on them with source `dpg_legacy`, the lowest source in the
// precedence order (official PDF > official page > editorial verified > DPG legacy). It never overrides or duplicates what the official page already states: only attributes
// the SKU has no known / conflicting official value for (and no official "stated as a range" or evidenced "not applicable") are staged. Evidence names the legacy product and the labels. Written through the patch engine (manifest, one atomic
// batch, before-images, set-based rollback); a replay of the same payload changes nothing.
//
// payload JSON: [[legacy_product_id, name, [[label, value], ...]], ...] (gzip + base64 in a dispatch input; sha256 of the decoded text pinned).
import { extractSkuFacts } from '../../../supabase/functions/_shared/catalogue/attributes.mjs'
import { decodePayload } from './pinned-payload.mjs'
import { applyPatch, stagePatch } from './patch-engine.mjs'

export const LEGACY_VERSION = 'dpg_legacy-extractor/1'
export const LEGACY_LABEL = 'dpg-legacy-gap-fill'
const MAX_PRODUCTS = 5000
const MAX_PAIRS = 80
const fail = (code, detail = '') => { throw new Error(detail ? `${code}:${detail}` : code) }

/** Pure: the decoded JSON text -> validated products. */
export function parseLegacyPayload(text) {
  let data
  try { data = JSON.parse(text) } catch { fail('PAYLOAD_NOT_JSON') }
  if (!Array.isArray(data) || !data.length) fail('PAYLOAD_EMPTY')
  if (data.length > MAX_PRODUCTS) fail('PAYLOAD_TOO_MANY_ROWS')
  let last = 0
  return data.map((row, i) => {
    if (!Array.isArray(row) || row.length !== 3) fail('PAYLOAD_ROW_INVALID', String(i))
    const [id, name, pairs] = row
    if (!Number.isInteger(id) || id <= last) fail('PAYLOAD_IDS_NOT_ASCENDING_UNIQUE', String(i))
    last = id
    if (typeof name !== 'string' || name.length > 300) fail('PAYLOAD_NAME_INVALID', String(i))
    if (!Array.isArray(pairs) || pairs.length > MAX_PAIRS || !pairs.every((p) => Array.isArray(p) && p.length === 2 && typeof p[0] === 'string' && typeof p[1] === 'string' && p[0].length <= 120 && p[1].length <= 400)) fail('PAYLOAD_SPECS_INVALID', String(i))
    return { legacy_product_id: id, name, specs: pairs }
  })
}

const LOOKUP_SQL = `select t.legacy_id::int as legacy_product_id, s.id as sku_id, s.brand, s.market, s.mfr_code, p.type48,
    coalesce((select array_agg(distinct v.attribute_key) from dpg_catalog.attribute_value v where v.sku_id = s.id and v.source in ('official_pdf', 'official_page')
      and (v.state in ('known', 'conflict') or v.evidence ->> 'reason' = 'range_not_modelled' or v.evidence ->> 'not_applicable' = 'true')), '{}'::text[]) as official,
    coalesce((select array_agg(distinct v.attribute_key) from dpg_catalog.attribute_value v where v.sku_id = s.id
      and (v.state in ('known', 'conflict') or v.evidence ->> 'reason' = 'range_not_modelled' or v.evidence ->> 'not_applicable' = 'true')), '{}'::text[]) as occupied
  from unnest($1::int[]) as t(legacy_id)
  join dpg_catalog.legacy_link l on l.legacy_product_id = t.legacy_id and l.match in ('exact', 'adapter_rule')
  join dpg_catalog.sku s on s.id = l.sku_id
  join dpg_catalog.product p on p.id = s.product_id
  order by t.legacy_id, s.id`

const countBy = (rows, f) => rows.reduce((acc, r) => { const k = f(r); acc[k] = (acc[k] ?? 0) + 1; return acc }, {})

/** Pure: the gap-fill rows from the payload and the TEST lookup. */
export function buildLegacyRows(products, lookup) {
  const byId = new Map()
  for (const r of lookup) byId.set(r.legacy_product_id, [...(byId.get(r.legacy_product_id) ?? []), r])
  const rows = []
  const unlinked = []
  const seenSku = new Set()
  for (const p of products) {
    const skus = byId.get(p.legacy_product_id) ?? []
    if (!skus.length) { unlinked.push(p.legacy_product_id); continue }
    if (skus.length > 1) fail('AMBIGUOUS_LEGACY_LINK', String(p.legacy_product_id))
    const sku = skus[0]
    const key = `${sku.brand}|${sku.market}|${sku.mfr_code}`
    if (seenSku.has(key)) fail('TWO_LEGACY_PRODUCTS_ONE_SKU', key)
    seenSku.add(key)
    // The legacy gap-fill is a lower-precedence source. Preserve every existing known/conflicting value and every
    // explicit range/not-applicable decision, including prior dpg_legacy values; fill gaps only.
    const have = new Set([...(sku.official ?? []), ...(sku.occupied ?? [])])
    const facts = extractSkuFacts({
      brand: sku.brand, mfr_code: sku.mfr_code, type48: sku.type48, title: p.name, specs: p.specs, source: 'dpg_legacy',
      evidence: { source: 'dpg_legacy', legacy_product_id: p.legacy_product_id },
    })
    for (const f of facts) {
      if (have.has(f.key.attribute_key)) continue // the manufacturer already states it: the legacy value is never staged beside it
      rows.push({ key: { ...f.key, market: sku.market }, payload: f.payload })
    }
  }
  return { rows, unlinked }
}

export async function m2LegacyValues(client, { payloadGzB64, payloadSha256 }, log = () => {}) {
  const products = parseLegacyPayload(decodePayload(payloadGzB64, payloadSha256))
  const lookup = (await client.query(LOOKUP_SQL, [products.map((p) => p.legacy_product_id)])).rows
  const { rows, unlinked } = buildLegacyRows(products, lookup)
  if (!rows.length) return { payload_products: products.length, unlinked: unlinked.length, facts: 0, by_state: {}, by_attribute: {}, patch: null }
  const staged = await stagePatch(client, { kind: 'attribute_value', producer: 'claude', label: LEGACY_LABEL, version: LEGACY_VERSION, rows })
  const applied = await applyPatch(client, staged.id)
  log({ step: 'legacy-values', ...applied })
  return {
    payload_products: products.length, unlinked: unlinked.length, facts: rows.length,
    by_state: countBy(rows, (r) => r.payload.state), by_attribute: countBy(rows, (r) => r.key.attribute_key),
    patch: { id: staged.id, manifest_sha256: staged.manifest_sha256, existing: staged.existing, ...applied },
  }
}
