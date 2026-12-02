// Project CA (#618) M2.4: online voucher reconciliation on TEST. The voucher amounts live in the legacy Production catalogue (read-only export by the agent, a few hundred
// rows). They reach the lane as ONE small pinned payload (gzip + base64 in a dispatch input, sha256 of the decoded text pinned in the request), are resolved to the exact
// catalogue SKU through `legacy_link` (exact code or the evidenced adapter rule; a `review` link is never used), judged by deterministic money rules and written through the
// same patch engine as everything else (manifest, one atomic batch, before-images, set-based rollback). Nothing is guessed: a voucher is `valid` only when the legacy
// canonical selling price equals the price already held in TEST for that exact SKU and the voucher is strictly below it; anything else is kept as `held` / `conflict`
// with a reason, never silently dropped and never applied.
//
// payload text: one line per legacy product, `legacy_product_id,voucher_vnd,canonical_effective_price_vnd,checked_epoch_seconds`, ascending by id, "\n" separated.
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { applyPatch, stagePatch } from './patch-engine.mjs'

export const VOUCHER_VERSION = 'voucher-reconcile/1'
export const VOUCHER_LABEL = 'voucher-reconciliation'
export const MAX_PAYLOAD_ROWS = 20000
const MAX_DECODED_BYTES = 2 * 1024 * 1024
const fail = (code, detail = '') => { throw new Error(detail ? `${code}:${detail}` : code) }
const INT = /^[1-9][0-9]{0,14}$/

/** Pure: gzip+base64 text -> the decoded text, refused unless its sha256 is exactly the pinned one. */
export function decodePayload(gzB64, sha256) {
  if (typeof gzB64 !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(gzB64)) fail('PAYLOAD_NOT_BASE64')
  if (!/^[0-9a-f]{64}$/.test(sha256 ?? '')) fail('PAYLOAD_SHA256_REQUIRED')
  let text
  try { text = gunzipSync(Buffer.from(gzB64, 'base64'), { maxOutputLength: MAX_DECODED_BYTES }).toString('utf8') } catch { fail('PAYLOAD_NOT_GZIP') }
  if (createHash('sha256').update(text, 'utf8').digest('hex') !== sha256) fail('PAYLOAD_SHA256_MISMATCH')
  return text
}

/** Pure: the text -> rows. Strict: unique ascending ids, integers only, no blank or extra fields. */
export function parsePayload(text) {
  const lines = text.endsWith('\n') ? text.slice(0, -1).split('\n') : text.split('\n')
  if (!lines.length || (lines.length === 1 && lines[0] === '')) fail('PAYLOAD_EMPTY')
  if (lines.length > MAX_PAYLOAD_ROWS) fail('PAYLOAD_TOO_MANY_ROWS')
  let last = 0
  return lines.map((line, i) => {
    const f = line.split(',')
    if (f.length !== 4 || !f.every((x) => INT.test(x))) fail('PAYLOAD_LINE_INVALID', String(i + 1))
    const [id, voucher, effective, checked] = f.map(Number)
    if (id <= last) fail('PAYLOAD_IDS_NOT_ASCENDING_UNIQUE', String(i + 1))
    last = id
    return { legacy_product_id: id, voucher_vnd: voucher, canonical_effective_vnd: effective, checked_epoch: checked }
  })
}

/** Pure: the money rules. `price` is the valid price already held in TEST for the exact SKU (price, else sale, else list), or null. */
export function decideVoucher({ voucher_vnd: voucher, canonical_effective_vnd: canonical, price }) {
  if (price == null) return { state: 'held', reason: 'NO_VALID_PRICE' }
  if (Number(canonical) !== Number(price)) return { state: 'conflict', reason: 'PRICE_BASIS_MISMATCH' }
  if (Number(voucher) >= Number(price)) return { state: 'conflict', reason: 'VOUCHER_NOT_BELOW_PRICE' }
  return { state: 'valid', reason: null }
}

const LOOKUP_SQL = `select t.legacy_id::int as legacy_product_id, l.match, s.brand, s.market, s.mfr_code,
    coalesce(pr.price, pr.sale_price, pr.list_price)::bigint as price
  from unnest($1::int[]) as t(legacy_id)
  left join dpg_catalog.legacy_link l on l.legacy_product_id = t.legacy_id and l.match in ('exact', 'adapter_rule')
  left join dpg_catalog.sku s on s.id = l.sku_id
  left join dpg_catalog.price pr on pr.sku_id = s.id and pr.status = 'valid'
  order by t.legacy_id, s.id`

const countBy = (rows, f) => rows.reduce((acc, r) => { const k = f(r); acc[k] = (acc[k] ?? 0) + 1; return acc }, {})

/** Builds the voucher patch rows from the payload rows and the TEST lookup. Pure. Unlinked ids are counted, never written. */
export function buildVoucherRows(payloadRows, lookupRows) {
  const byId = new Map()
  for (const r of lookupRows) byId.set(r.legacy_product_id, [...(byId.get(r.legacy_product_id) ?? []), r])
  const patchRows = []
  const unlinked = []
  const seenSku = new Set()
  for (const p of payloadRows) {
    const found = (byId.get(p.legacy_product_id) ?? []).filter((x) => x.mfr_code != null)
    if (!found.length) { unlinked.push(p.legacy_product_id); continue }
    if (found.length > 1) fail('AMBIGUOUS_LEGACY_LINK', String(p.legacy_product_id))
    const row = found[0]
    const skuKey = `${row.brand}|${row.market}|${row.mfr_code}`
    if (seenSku.has(skuKey)) fail('TWO_LEGACY_PRODUCTS_ONE_SKU', skuKey) // one voucher per SKU: undecidable, the patch is not written
    seenSku.add(skuKey)
    const decision = decideVoucher({ ...p, price: row.price == null ? null : Number(row.price) })
    patchRows.push({
      key: { brand: row.brand, market: row.market, mfr_code: row.mfr_code },
      payload: {
        amount_vnd: p.voucher_vnd, state: decision.state, ...(decision.reason ? { reason: decision.reason } : {}), source: 'dpg_legacy',
        legacy_product_id: p.legacy_product_id, price_status: 'PRICE_VERIFIED', as_of: new Date(p.checked_epoch * 1000).toISOString(),
      },
    })
  }
  return { patchRows, unlinked }
}

/** The lane operation: decode, resolve, judge, stage and apply as one patch. Returns counts only (no codes, no amounts). */
export async function m2Vouchers(client, { payloadGzB64, payloadSha256 }, log = () => {}) {
  const rows = parsePayload(decodePayload(payloadGzB64, payloadSha256))
  const lookup = (await client.query(LOOKUP_SQL, [rows.map((r) => r.legacy_product_id)])).rows
  const { patchRows, unlinked } = buildVoucherRows(rows, lookup)
  if (!patchRows.length) fail('NO_VOUCHER_ROW_RESOLVED')
  const staged = await stagePatch(client, { kind: 'voucher', producer: 'claude', label: VOUCHER_LABEL, version: VOUCHER_VERSION, rows: patchRows })
  const applied = await applyPatch(client, staged.id)
  log({ step: 'vouchers', ...applied })
  return {
    payload_rows: rows.length, resolved: patchRows.length, unlinked: unlinked.length,
    by_state: countBy(patchRows, (r) => r.payload.state),
    by_reason: countBy(patchRows.filter((r) => r.payload.reason), (r) => r.payload.reason),
    patch: { id: staged.id, manifest_sha256: staged.manifest_sha256, existing: staged.existing, ...applied },
  }
}
