// Project CA (#618) M2 D01 (Owner decision, 2026-12-02): the latest valid DPG website commercial record first, across the whole in-scope catalogue, on the SAME exact SKU and a coherent
// list / sale / voucher basis; where no newer valid record exists the valid old DPG/Hita commercial data is kept; history, source, version and time are preserved; absence, withdrawal
// and conflict are distinguished; no price is invented and no manufacturer MSRP is substituted. The website record is a read-only export of the Production canonical fields
// (nothing is written to Production), pinned by sha256, resolved to the exact SKU through `legacy_link` (exact code or the evidenced adapter rule), judged by deterministic rules and
// written as ONE commercial patch (one atomic batch, before-images, set-based rollback, replay changes nothing).
//
// payload text, one line per legacy product, ascending by id ("\n" separated); `ep` = seconds since EPOCH_BASE of the canonical check time:
//   S,id,ep                          website record equals the legacy list / sale / price held in TEST, no voucher
//   V,id,voucher,ep                  same price basis as the legacy record, with an online voucher
//   U,id,regular,promo,voucher,ep    website record carries its own prices (promo and voucher may be empty)
//   C,id,ep                          website verified "contact for a quote" (no public price)
//   D,id,ep                          website verified discontinued
//   N,id                             no website commercial record (absent, not withdrawn)
// B01 Owner-authorized exact legacy-priority rows use distinct classes so the existing second-export guard
// stays active for ordinary website exports:
//   L,id,regular,promo,voucher,ep     current verified legacy selling tuple
//   Q,id,ep                          current verified legacy contact-for-quote state
//   X,id,ep                          current verified legacy discontinued state
import { applyPatch, stagePatch } from './patch-engine.mjs'
import { decodePayload } from './pinned-payload.mjs'

export const COMMERCIAL_VERSION = 'commercial/1'
export const COMMERCIAL_LABEL = 'latest-website-commercial-record'
export const EPOCH_BASE = 1795000000
const MAX_ROWS = 20000
const fail = (code, detail = '') => { throw new Error(detail ? `${code}:${detail}` : code) }
const INT = /^[1-9][0-9]{0,14}$/
const OPT = /^(?:[1-9][0-9]{0,14})?$/
const WEBSITE_STATUS = Object.freeze({ S: 'PRICE_VERIFIED', V: 'PRICE_VERIFIED', U: 'PRICE_VERIFIED', L: 'PRICE_VERIFIED', C: 'CONTACT_VERIFIED', D: 'DISCONTINUED', Q: 'CONTACT_VERIFIED', X: 'DISCONTINUED' })

/** Pure: the decoded text -> rows. Strict shapes, unique ascending ids. */
export function parseCommercialPayload(text) {
  const lines = text.endsWith('\n') ? text.slice(0, -1).split('\n') : text.split('\n')
  if (!lines.length || (lines.length === 1 && lines[0] === '')) fail('PAYLOAD_EMPTY')
  if (lines.length > MAX_ROWS) fail('PAYLOAD_TOO_MANY_ROWS')
  let last = 0
  return lines.map((line, i) => {
    const f = line.split(',')
    const cls = f[0]
    const bad = () => fail('PAYLOAD_LINE_INVALID', String(i + 1))
    const ok = (re, v) => (re.test(v) ? v : bad())
    let row
    if (cls === 'S' && f.length === 3) row = { cls, id: ok(INT, f[1]), ep: ok(INT, f[2]) }
    else if (cls === 'V' && f.length === 4) row = { cls, id: ok(INT, f[1]), voucher: ok(INT, f[2]), ep: ok(INT, f[3]) }
    else if ((cls === 'U' || cls === 'L') && f.length === 6) row = { cls, id: ok(INT, f[1]), regular: ok(INT, f[2]), promo: ok(OPT, f[3]), voucher: ok(OPT, f[4]), ep: ok(INT, f[5]) }
    else if (['C', 'D', 'Q', 'X'].includes(cls) && f.length === 3) row = { cls, id: ok(INT, f[1]), ep: ok(INT, f[2]) }
    else if (cls === 'N' && f.length === 2) row = { cls, id: ok(INT, f[1]) }
    else bad()
    row.id = Number(row.id)
    if (row.id <= last) fail('PAYLOAD_IDS_NOT_ASCENDING_UNIQUE', String(i + 1))
    last = row.id
    for (const k of ['ep', 'voucher', 'regular', 'promo']) if (row[k] !== undefined) row[k] = row[k] === '' ? null : Number(row[k])
    return row
  })
}

const iso = (ep) => new Date((EPOCH_BASE + ep) * 1000).toISOString()
const num = (v) => (v === null || v === undefined ? null : Number(v))
const sameMoney = (a, b) => num(a) === num(b)

/**
 * Pure: one website record against the current TEST commercial state of the exact SKU. Returns the commercial patch row and the outcome counters.
 * `cur` = { price: {list_price, sale_price, price, status, as_of, source, basis} | null, voucher: {...} | null, match }.
 */
export function decideCommercial(w, cur, key) {
  const legacy = cur.price
  const legacyValid = legacy && legacy.status === 'valid'
  const ownerLegacyPriority = ['L', 'Q', 'X'].includes(w.cls)
  const decisionClass = w.cls === 'L' ? 'U' : w.cls === 'Q' ? 'C' : w.cls === 'X' ? 'D' : w.cls
  if (ownerLegacyPriority && !['exact', 'adapter_rule'].includes(cur.match)) fail('LEGACY_IDENTITY_NOT_TRUSTED', `${key.mfr_code}`)
  const out = { key, payload: { legacy_product_id: w.id } }
  if (legacy && (legacy.source === 'dpg_manual' || String(legacy.invalidated_reason ?? '').startsWith('website_'))) {
    const sameObservation = w.ep !== undefined && legacy.as_of && new Date(legacy.as_of).toISOString() === iso(w.ep)
    if (w.cls === 'L') {
      const effective = w.promo ?? w.regular
      const samePrice = legacyValid && sameMoney(legacy.list_price, w.regular) && sameMoney(legacy.price, effective)
      if (sameObservation && !samePrice) fail('LEGACY_PRIORITY_REPLAY_MISMATCH', `${key.mfr_code}`)
      const sameVoucher = w.voucher === null
        ? cur.voucher?.state !== 'valid'
        : cur.voucher?.state === 'valid' && sameMoney(cur.voucher.amount_vnd, w.voucher)
      if (sameObservation && samePrice && sameVoucher) return { row: null, outcome: 'already_applied', price_changed: false, voucher: null }
    } else if (w.cls === 'Q' || w.cls === 'X') {
      if (sameObservation) {
        const expectedReason = w.cls === 'Q' ? 'website_contact_for_quote' : 'website_discontinued'
        if (legacy.status !== 'invalidated' || legacy.invalidated_reason !== expectedReason) fail('LEGACY_STATUS_REPLAY_MISMATCH', `${key.mfr_code}`)
        if (cur.voucher?.state !== 'valid') return { row: null, outcome: 'already_applied', price_changed: false, voucher: null }
      }
    } else if (w.cls === 'U' && sameObservation) {
      const effective = w.promo ?? w.regular
      const samePrice = legacyValid && sameMoney(legacy.list_price, w.regular) && sameMoney(legacy.price, effective)
      const sameVoucher = w.voucher === null || (cur.voucher?.state === 'valid' && sameMoney(cur.voucher.amount_vnd, w.voucher))
      if (!samePrice || !sameVoucher) fail('WEBSITE_REPLAY_MISMATCH', `${key.mfr_code}`)
      return { row: null, outcome: 'already_applied', price_changed: false, voucher: null }
    } else if (sameObservation && w.cls !== 'N') {
      return { row: null, outcome: 'already_applied', price_changed: false, voucher: null }
    }
    // The Owner's L/Q/X classes are pinned current legacy observations and may take priority over an older TEST
    // dpg_manual observation. Ordinary second website exports remain fail-closed.
    if (w.cls !== 'N' && !ownerLegacyPriority) fail('SECOND_WEBSITE_EXPORT_NEEDS_A_SUPERSESSION_STEP', `${key.mfr_code}`)
  }
  if (w.cls === 'L' && legacyValid) {
    const effective = w.promo ?? w.regular
    const samePrice = sameMoney(legacy.list_price, w.regular) && sameMoney(legacy.price, effective)
    const sameVoucher = w.voucher === null
      ? cur.voucher?.state !== 'valid'
      : cur.voucher?.state === 'valid' && sameMoney(cur.voucher.amount_vnd, w.voucher)
    if (samePrice && sameVoucher) return { row: null, outcome: 'verified_unchanged', price_changed: false, voucher: null }
  }
  const legacySection = (applied, reason) => legacy && legacy.source !== 'dpg_manual' && {
    observed_at: legacy.as_of ? new Date(legacy.as_of).toISOString() : '1970-01-01T00:00:00.000Z',
    list_price: num(legacy.list_price), sale_price: num(legacy.sale_price), price: num(legacy.price), applied, ...(reason ? { reason } : {}),
    ...(!legacy.as_of ? { reason: reason ? `${reason};as_of_unknown` : 'as_of_unknown' } : {}),
  }
  const expect = legacy && { list_price: num(legacy.list_price), sale_price: num(legacy.sale_price), price: num(legacy.price) }
  const t = { outcome: null, price_changed: false, voucher: null }

  if (w.cls === 'N') { // absent: the valid old commercial data stays, nothing is withdrawn
    if (legacy) out.payload.legacy = legacySection(!!legacyValid, legacyValid ? 'no_newer_valid_website_record' : 'old_record_not_valid_and_no_newer_record')
    t.outcome = legacyValid ? 'fallback' : 'absent'
    return { row: out.payload.legacy ? out : null, ...t }
  }
  const observed_at = iso(w.ep)
  if (decisionClass === 'C' || decisionClass === 'D') { // verified withdrawal of the public price
    const reason = decisionClass === 'C' ? 'website_contact_for_quote' : 'website_discontinued'
    out.payload.website = { observed_at, website_status: WEBSITE_STATUS[decisionClass], outcome: 'withdrawn', reason, applied: true }
    if (legacy) out.payload.legacy = legacySection(false, `withdrawn_by_website_record:${reason}`)
    if (legacyValid) {
      out.payload.price = { source: 'dpg_manual', list_price: num(legacy.list_price), sale_price: num(legacy.sale_price), price: num(legacy.price), as_of: observed_at, basis: legacy.basis, status: 'invalidated', invalidated_reason: reason }
      out.payload.expect = expect
      t.price_changed = true
    }
    if (ownerLegacyPriority && cur.voucher?.state === 'valid') {
      out.payload.voucher = { amount_vnd: num(cur.voucher.amount_vnd), state: 'held', reason: `LEGACY_${decisionClass === 'C' ? 'CONTACT' : 'DISCONTINUED'}_HAS_NO_BUYABLE_VOUCHER`, price_status: WEBSITE_STATUS[decisionClass], as_of: observed_at }
      t.voucher = 'held'
    }
    t.outcome = 'withdrawn'
    return { row: out, ...t }
  }
  // verified record: derive the website prices
  let regular, promo, voucher
  if (decisionClass === 'U') { regular = w.regular; promo = w.promo; voucher = w.voucher }
  else if (!legacy || !legacyValid) { // S / V claim equality with a legacy record that TEST does not hold as valid: undecidable
    out.payload.website = { observed_at, website_status: 'PRICE_VERIFIED', outcome: 'conflict', reason: 'equal_to_legacy_claimed_but_no_valid_legacy_price', applied: false }
    if (legacy) out.payload.legacy = legacySection(false, 'old_record_not_valid')
    if (w.cls === 'V') out.payload.voucher = { amount_vnd: w.voucher, state: 'held', reason: 'NO_VALID_PRICE', price_status: 'PRICE_VERIFIED', as_of: observed_at }
    t.outcome = 'conflict'; t.voucher = w.cls === 'V' ? 'held' : null
    return { row: out, ...t }
  } else { regular = num(legacy.list_price); promo = num(legacy.price) < regular ? num(legacy.price) : null; voucher = w.cls === 'V' ? w.voucher : null } // the export states "same list and price as the legacy record"
  const effective = promo ?? regular
  const coherent = regular > 0 && (promo === null || (promo > 0 && promo < regular))
  const website = { observed_at, website_status: 'PRICE_VERIFIED', list_price: regular, sale_price: promo, price: coherent ? effective : null, ...(voucher ? { voucher_vnd: voucher } : {}) }
  if (!coherent) {
    out.payload.website = { ...website, price: null, outcome: 'conflict', reason: 'incoherent_price_basis', applied: false }
    if (legacy) out.payload.legacy = legacySection(!!legacyValid, 'newer_record_incoherent')
    if (voucher) out.payload.voucher = { amount_vnd: voucher, state: 'conflict', reason: 'PRICE_BASIS_MISMATCH', price_status: 'PRICE_VERIFIED', as_of: observed_at }
    t.outcome = 'conflict'; t.voucher = voucher ? 'conflict' : null
    return { row: out, ...t }
  }
  const equal = legacyValid && sameMoney(legacy.list_price, regular) && sameMoney(legacy.price, effective) // the legacy sale column is an artefact of the old import: list and effective price decide
  if (equal) {
    out.payload.website = { ...website, outcome: 'confirmed', reason: w.cls === 'L' ? 'owner_legacy_priority_equal_to_test' : w.cls === 'U' ? 'equal_to_legacy' : 'equal_to_legacy_per_export', applied: true }
    out.payload.legacy = legacySection(true, 'confirmed_by_website_record')
    t.outcome = 'confirmed'
  } else {
    const isNew = !legacyValid
    out.payload.website = { ...website, outcome: isNew ? 'new' : 'updated', reason: isNew ? 'no_valid_old_price' : w.cls === 'L' ? 'owner_legacy_priority_superseded_test_catalogue' : 'differs_from_old_price', applied: true }
    if (legacy) out.payload.legacy = legacySection(false, isNew ? 'old_record_not_valid' : 'superseded_by_website_record')
    out.payload.price = { source: 'dpg_manual', list_price: regular, sale_price: promo, price: effective, as_of: observed_at, basis: cur.match === 'adapter_rule' ? 'adapter_rule' : 'exact', status: 'valid', invalidated_reason: null }
    if (legacy) out.payload.expect = expect
    t.outcome = isNew ? 'new' : 'updated'; t.price_changed = true
  }
  if (voucher) {
    const valid = voucher > 0 && voucher < effective
    out.payload.voucher = valid ? { amount_vnd: voucher, state: 'valid', price_status: 'PRICE_VERIFIED', as_of: observed_at }
      : { amount_vnd: voucher, state: 'conflict', reason: 'VOUCHER_NOT_BELOW_PRICE', price_status: 'PRICE_VERIFIED', as_of: observed_at }
    t.voucher = valid ? 'valid' : 'conflict'
  } else if (w.cls === 'L' && cur.voucher?.state === 'valid') {
    // A missing legacy voucher does not prove that an older TEST voucher still applies to the selected legacy price.
    out.payload.voucher = { amount_vnd: num(cur.voucher.amount_vnd), state: 'held', reason: 'LEGACY_PRICE_HAS_NO_VERIFIED_VOUCHER', price_status: 'PRICE_VERIFIED', as_of: observed_at }
    t.voucher = 'held'
  }
  return { row: out, ...t }
}

const LOOKUP_SQL = `select t.legacy_id::int as legacy_product_id, l.match, s.id as sku_id, s.brand, s.market, s.mfr_code,
    case when pr.sku_id is null then null else to_jsonb(pr) end as price, case when v.sku_id is null then null else to_jsonb(v) end as voucher
  from unnest($1::int[]) as t(legacy_id)
  left join dpg_catalog.legacy_link l on l.legacy_product_id = t.legacy_id and l.match in ('exact', 'adapter_rule')
  left join dpg_catalog.sku s on s.id = l.sku_id
  left join dpg_catalog.price pr on pr.sku_id = s.id
  left join dpg_catalog.voucher v on v.sku_id = s.id
  order by t.legacy_id, s.id`

const bump = (o, k, n = 1) => { o[k] = (o[k] ?? 0) + n }

/**
 * Pure: all decisions of a payload. Unlinked products are counted and never written. Two legacy products can describe the SAME exact SKU (an exact code and an adapter-rule code): the
 * product the SKU's current price already follows wins, else the exact link over the adapter link; if still undecidable both are skipped and counted (two price versions are never mixed).
 */
export function buildCommercialRows(payloadRows, lookup) {
  const byId = new Map()
  for (const r of lookup) byId.set(r.legacy_product_id, [...(byId.get(r.legacy_product_id) ?? []), r])
  const counts = { outcome: {}, voucher: {}, price_changed: 0, verified_unchanged: 0, unlinked: 0, alternate_product_skipped: 0, ambiguous_two_products: 0 }
  const candidates = new Map() // sku key -> [{ w, s }]
  for (const w of payloadRows) {
    const found = (byId.get(w.id) ?? []).filter((x) => x.mfr_code != null)
    if (!found.length) { counts.unlinked += 1; continue }
    if (found.length > 1) fail('AMBIGUOUS_LEGACY_LINK', String(w.id))
    const s = found[0]
    const skuKey = `${s.brand}|${s.market}|${s.mfr_code}`
    candidates.set(skuKey, [...(candidates.get(skuKey) ?? []), { w, s }])
  }
  const rows = []
  for (const list of candidates.values()) {
    let chosen = list[0]
    if (list.length > 1) {
      const followed = list.filter((c) => c.s.price && Number(c.s.price.legacy_product_id) === c.w.id)
      const exact = list.filter((c) => c.s.match === 'exact')
      const pick = followed.length === 1 ? followed : exact.length === 1 ? exact : null
      if (!pick) { counts.ambiguous_two_products += list.length; continue }
      chosen = pick[0]
      counts.alternate_product_skipped += list.length - 1
    }
    const { w, s } = chosen
    const d = decideCommercial(w, { price: s.price, voucher: s.voucher, match: s.match }, { brand: s.brand, market: s.market, mfr_code: s.mfr_code })
    bump(counts.outcome, d.outcome)
    if (d.outcome === 'verified_unchanged') counts.verified_unchanged += 1
    if (d.price_changed) counts.price_changed += 1
    if (d.voucher) bump(counts.voucher, d.voucher)
    if (d.row) rows.push(d.row)
  }
  return { rows, counts }
}

/** The lane operation. Counts only (no codes, no amounts). */
export async function m2Commercial(client, { payloadGzB64, payloadSha256 }, log = () => {}) {
  const payload = parseCommercialPayload(decodePayload(payloadGzB64, payloadSha256))
  const lookup = (await client.query(LOOKUP_SQL, [payload.map((r) => r.id)])).rows
  const { rows, counts } = buildCommercialRows(payload, lookup)
  const classes = payload.reduce((acc, r) => { bump(acc, r.cls); return acc }, {})
  if (!rows.length) return { payload_rows: payload.length, classes, ...counts, patch: null }
  const staged = await stagePatch(client, { kind: 'voucher', producer: 'claude', label: COMMERCIAL_LABEL, version: COMMERCIAL_VERSION, rows })
  const applied = await applyPatch(client, staged.id)
  log({ step: 'commercial', ...applied })
  return { payload_rows: payload.length, classes, ...counts, patch: { id: staged.id, manifest_sha256: staged.manifest_sha256, existing: staged.existing, ...applied } }
}
