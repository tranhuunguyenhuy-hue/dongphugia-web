// Project CA (#618) Foundation: the DIRECT write path of the catalogue for the developer agents (TEST). One small package in, one atomic transaction, nothing printed but counts, states and reasons.
//   m2-ingest-check   validates and DRY-RUNS the package: every check and every write runs, then the transaction is rolled back (nothing is kept, no patch is recorded)
//   m2-ingest         the same package for real: ONE transaction, ONE batch (m2:ingest:<label>), before-images in change_log, replay = no-op, `m2-rollback` undoes it exactly
//   m2-item-read      read-only: the exact items by brand / market / code, with identity, attribute states, content, media, price and eligibility
// A package (`catalogue-ingest/1`) carries ITEM rows (new or existing evidenced items and official options) and PATCHES of the existing kinds (attribute values, content, media metadata, commercial
// record, dictionary). Items are written first, so the patches of the same package resolve the items it creates. The package travels as the pinned payload (gzip + base64, sha256 of the text), the
// same small route as m2-commercial. Nothing here widens a role, bypasses a constraint or touches Production.
import { applyPatch, ingestItems, KINDS, LOCK, PRODUCERS, stagePatch } from './patch-engine.mjs'
import { decodePayload } from './pinned-payload.mjs'

export const INGEST_SCHEMA = 'catalogue-ingest/1'
export const READ_SCHEMA = 'catalogue-item-read/1'
const fail = (code, detail = '') => { throw new Error(detail ? `${code}:${detail}` : code) }
const MAX_ITEMS = 500
const MAX_PATCHES = 20
const MAX_PATCH_ROWS = 3000
const MAX_READ = 100

const LABEL = /^[a-z0-9][a-z0-9._-]{2,59}$/
const BRAND = /^[A-Z][A-Z0-9_]{1,19}$/
const MARKET = /^[A-Z]{2}$/
const SHA = /^[0-9a-f]{64}$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const KEY = /^[^\s\u0000-\u001f][^\u0000-\u001f]{0,118}[^\s\u0000-\u001f]$|^[^\s\u0000-\u001f]$/ // no control characters, no leading or trailing space
const CODE = /^[^\s#][^\s]{0,78}$/ // a manufacturer code has no space and does not start with `#` (`#` is an option suffix; `#PARENT` is refused separately)
const TYPE48 = /^(T\d{2}(\.\d{2}[abc]?)?|OUT_OF_SCOPE_KITCHEN)$/
const READ_CODE = /^[^\s#\u0000-\u001f][^\u0000-\u001f]{0,78}$/ // a code to look up: case and spaces are normalised exactly like code_key (upper-case, no whitespace)
const URL_HTTPS = /^https:\/\/[^\s]{4,480}$/
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const text = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v)

/** Pure: the shape of one item row. Returns reason codes (closed field sets: an unknown field is refused, never ignored). */
export function validateItem(item) {
  const r = []
  const closed = (obj, allowed, path) => { for (const k of Object.keys(obj)) if (!allowed.includes(k)) r.push(`FIELD_NOT_ALLOWED:${path}.${k}`) }
  if (!isObject(item)) return ['ITEM_NOT_AN_OBJECT']
  closed(item, ['brand', 'market', 'source', 'product', 'sku', 'codes'], 'item')
  if (!BRAND.test(item.brand ?? '')) r.push('BRAND_INVALID')
  if (item.market !== undefined && !MARKET.test(item.market)) r.push('MARKET_INVALID')
  if (!isObject(item.product)) r.push('PRODUCT_REQUIRED')
  else {
    closed(item.product, ['product_key', 'official_title', 'display_name', 'type48', 'kind', 'lifecycle'], 'product')
    if (typeof item.product.product_key !== 'string' || !KEY.test(item.product.product_key)) r.push('PRODUCT_KEY_INVALID')
    for (const f of ['official_title', 'display_name']) if (item.product[f] !== undefined && !text(item.product[f], 300)) r.push(`${f.toUpperCase()}_INVALID`)
    if (item.product.type48 !== undefined && !TYPE48.test(item.product.type48)) r.push('TYPE48_INVALID')
    if (item.product.kind !== undefined && !['item', 'set', 'part'].includes(item.product.kind)) r.push('PRODUCT_KIND_INVALID') // kitchen_out_of_scope is never created from here
    if (item.product.lifecycle !== undefined && !['current', 'not_seen', 'archived'].includes(item.product.lifecycle)) r.push('LIFECYCLE_INVALID')
  }
  if (item.source !== undefined) {
    if (!isObject(item.source)) r.push('SOURCE_INVALID')
    else {
      closed(item.source, ['kind', 'authority', 'url', 'version', 'captured_on', 'content_sha256'], 'source')
      if (!['product_page', 'catalogue_pdf'].includes(item.source.kind)) r.push('SOURCE_KIND_INVALID')
      if (item.source.authority !== 'manufacturer') r.push('SOURCE_AUTHORITY_MUST_BE_MANUFACTURER') // legacy evidence has its own import path
      if (typeof item.source.url !== 'string' || !URL_HTTPS.test(item.source.url)) r.push('SOURCE_URL_INVALID')
      if (typeof item.source.content_sha256 !== 'string' || !SHA.test(item.source.content_sha256)) r.push('SOURCE_SHA256_INVALID')
      if (item.source.captured_on !== undefined && !DATE.test(item.source.captured_on)) r.push('SOURCE_CAPTURED_ON_INVALID')
      if (item.source.version !== undefined && !text(item.source.version, 80)) r.push('SOURCE_VERSION_INVALID')
    }
  }
  if (item.sku !== undefined) {
    if (!isObject(item.sku)) r.push('SKU_INVALID')
    else {
      closed(item.sku, ['mfr_code', 'option_label', 'is_option', 'dimensions'], 'sku')
      if (typeof item.sku.mfr_code !== 'string' || !CODE.test(item.sku.mfr_code) || /#PARENT$/i.test(item.sku.mfr_code)) r.push('MFR_CODE_INVALID')
      if (item.sku.option_label !== undefined && !text(item.sku.option_label, 120)) r.push('OPTION_LABEL_INVALID')
      if (item.sku.is_option !== undefined && typeof item.sku.is_option !== 'boolean') r.push('IS_OPTION_INVALID')
      if (item.sku.dimensions !== undefined && !text(item.sku.dimensions, 200)) r.push('DIMENSIONS_INVALID')
    }
  }
  if (item.codes !== undefined) {
    if (!isObject(item.sku)) r.push('CODES_REQUIRE_SKU')
    if (!Array.isArray(item.codes) || !item.codes.length || item.codes.length > 20) r.push('CODES_INVALID')
    else for (const c of item.codes) {
      if (!isObject(c)) { r.push('CODE_INVALID'); continue }
      closed(c, ['raw_code', 'role'], 'codes')
      if (typeof c.raw_code !== 'string' || !CODE.test(c.raw_code) || /#PARENT$/i.test(c.raw_code)) r.push('RAW_CODE_INVALID')
      if (c.role !== undefined && !['primary', 'page_title', 'system_code'].includes(c.role)) r.push('CODE_ROLE_INVALID') // legacy_dpg codes come from the legacy export only
    }
  }
  return r
}

/** Pure: the shape of a whole package. Returns [{ stage, seq?, reason }]; empty = valid. */
export function validatePackage(pkg) {
  const e = []
  if (!isObject(pkg)) return [{ stage: 'package', reason: 'PACKAGE_NOT_AN_OBJECT' }]
  for (const k of Object.keys(pkg)) if (!['schema', 'label', 'producer', 'items', 'patches'].includes(k)) e.push({ stage: 'package', reason: `FIELD_NOT_ALLOWED:${k}` })
  if (pkg.schema !== INGEST_SCHEMA) e.push({ stage: 'package', reason: 'SCHEMA_INVALID' })
  if (typeof pkg.label !== 'string' || !LABEL.test(pkg.label)) e.push({ stage: 'package', reason: 'LABEL_INVALID' })
  if (!PRODUCERS.includes(pkg.producer)) e.push({ stage: 'package', reason: 'PRODUCER_INVALID' })
  const items = pkg.items ?? []
  const patches = pkg.patches ?? []
  if (!Array.isArray(items) || items.length > MAX_ITEMS) e.push({ stage: 'package', reason: 'ITEMS_INVALID' })
  if (!Array.isArray(patches) || patches.length > MAX_PATCHES) e.push({ stage: 'package', reason: 'PATCHES_INVALID' })
  if (e.length) return e
  if (!items.length && !patches.length) return [{ stage: 'package', reason: 'PACKAGE_EMPTY' }]
  items.forEach((item, i) => { for (const reason of validateItem(item)) e.push({ stage: 'items', seq: i, reason }) }) // seq = zero-based index, like the rows of a patch
  patches.forEach((p, i) => {
    const stage = `patch:${i + 1}`
    if (!isObject(p)) return e.push({ stage, reason: 'PATCH_NOT_AN_OBJECT' })
    for (const k of Object.keys(p)) if (!['kind', 'label', 'version', 'rows'].includes(k)) e.push({ stage, reason: `FIELD_NOT_ALLOWED:${k}` })
    if (!Object.hasOwn(KINDS, p.kind)) e.push({ stage, reason: 'PATCH_KIND_NOT_SUPPORTED' })
    if (typeof p.label !== 'string' || !LABEL.test(p.label)) e.push({ stage, reason: 'PATCH_LABEL_INVALID' })
    if (typeof p.version !== 'string' || !text(p.version, 40)) e.push({ stage, reason: 'PATCH_VERSION_INVALID' })
    if (!Array.isArray(p.rows) || !p.rows.length || p.rows.length > MAX_PATCH_ROWS || !p.rows.every((r) => isObject(r) && isObject(r.key) && isObject(r.payload ?? {}))) e.push({ stage, reason: 'PATCH_ROWS_INVALID' })
  })
  return e.slice(0, 200)
}

const rejected = (stage, reasons, extra = {}) => ({ status: 'rejected', stage, rejected: reasons.slice(0, 50), total: reasons.length, ...extra })

/**
 * Validates (dry-run) or writes (apply) one package in ONE transaction. A refusal anywhere (shape, unresolved key, duplicate key with a different payload, constraint) rolls the WHOLE package back
 * and names the stage, the row number and the reason; nothing is half-written. `dryRun` runs every check and write and then rolls back. A replay of an applied package changes nothing.
 */
export async function m2Ingest(client, { payloadGzB64, payloadSha256 }, log = () => {}, { dryRun = false } = {}) {
  let pkg
  try { pkg = JSON.parse(decodePayload(payloadGzB64, payloadSha256)) } catch (error) { if (/^PAYLOAD_/.test(error.message)) throw error; fail('INGEST_PACKAGE_NOT_JSON') }
  const shape = validatePackage(pkg)
  if (shape.length) return { ...rejected('shape', shape), dry_run: dryRun }
  const batchRef = { id: null, label: `m2:ingest:${pkg.label}`, inputSha: payloadSha256 }
  const stages = []
  await client.query('begin')
  try {
    await client.query(LOCK)
    const items = pkg.items ?? []
    if (items.length) {
      const res = await ingestItems(client, items, batchRef)
      log({ step: 'items', rows: items.length, changed: res.changedTotal })
      if (res.reasons.length) { await client.query('rollback'); return { ...rejected('items', res.reasons), dry_run: dryRun } }
      stages.push({ stage: 'items', rows: items.length, changed: res.changedTotal, parts: res.stats })
    }
    for (const [index, p] of (pkg.patches ?? []).entries()) {
      const staged = await stagePatch(client, { kind: p.kind, producer: pkg.producer, label: `${pkg.label}:${p.label}`.slice(0, 120), version: p.version, rows: p.rows }, { inTx: true })
      const applied = await applyPatch(client, staged.id, { inTx: true, batchRef })
      log({ step: 'patch', n: index + 1, kind: p.kind, status: applied.status })
      if (applied.status !== 'applied') { await client.query('rollback'); return { ...rejected(`patch:${index + 1}`, applied.rejected ?? [{ reason: applied.status }], { kind: p.kind }), dry_run: dryRun } }
      stages.push({ stage: `patch:${index + 1}`, kind: p.kind, rows: p.rows.length, noop: applied.noop ?? false, inserted: applied.inserted ?? 0, updated: applied.updated ?? 0, parts: applied.parts })
    }
    const changed = stages.some((s) => (s.changed ?? 0) > 0 || (s.inserted ?? 0) + (s.updated ?? 0) > 0)
    if (dryRun) { await client.query('rollback'); return { status: 'validated', dry_run: true, package: pkg.label, would_change: changed, stages } }
    await client.query('commit')
    return { status: 'applied', package: pkg.label, noop: !changed, batch_id: batchRef.id, stages }
  } catch (error) {
    await client.query('rollback').catch(() => {})
    // a database constraint (check, foreign key, unique) refused a row: the package is gone with the transaction; only the constraint name is reported
    if (/^23/.test(error.code ?? '')) return { ...rejected('constraint', [{ reason: 'CONSTRAINT_VIOLATION', code: error.code, constraint: error.constraint ?? null, table: error.table ?? null }]), dry_run: dryRun }
    throw error
  }
}

/** Pure: the read request. `{ schema: 'catalogue-item-read/1', items: [{ brand, market?, code }] }` */
export function validateReadRequest(req) {
  if (!isObject(req) || req.schema !== READ_SCHEMA || !Array.isArray(req.items) || !req.items.length || req.items.length > MAX_READ) return ['READ_REQUEST_INVALID']
  const r = []
  req.items.forEach((x, i) => { if (!isObject(x) || !BRAND.test(x.brand ?? '') || (x.market !== undefined && !MARKET.test(x.market)) || typeof x.code !== 'string' || !READ_CODE.test(x.code)) r.push(`ITEM_${i + 1}_INVALID`) })
  return r
}

const READ_SQL = `
  with q as (select ordinality::int as seq, value->>'brand' as brand, coalesce(value->>'market', 'VN') as market, upper(regexp_replace(value->>'code', '\\s', '', 'g')) as code_key
             from jsonb_array_elements($1::jsonb) with ordinality),
  hit as (select q.seq, c.sku_id from q left join dpg_catalog.code c on c.brand = q.brand and c.market = q.market and c.code_key = q.code_key)
  select h.seq, jsonb_build_object(
    'found', s.id is not null,
    'identity', case when s.id is null then null else jsonb_build_object('brand', s.brand, 'market', s.market, 'mfr_code', s.mfr_code, 'option_label', s.option_label, 'is_option', s.is_option, 'status', s.status,
      'product_key', p.product_key, 'type48', p.type48, 'kind', p.kind, 'lifecycle', p.lifecycle, 'has_title', coalesce(p.display_name, p.official_title) is not null,
      'source', (select jsonb_build_object('kind', d.kind, 'authority', d.authority, 'url', d.url, 'captured_on', d.captured_on) from dpg_catalog.source_document d where d.id = p.source_document_id),
      'codes', (select coalesce(jsonb_agg(jsonb_build_object('raw_code', c.raw_code, 'role', c.role) order by c.id), '[]'::jsonb) from dpg_catalog.code c where c.sku_id = s.id)) end,
    'attributes', case when s.id is null then null else (select coalesce(jsonb_object_agg(x.state, x.n), '{}'::jsonb) from (select v.state, count(*) as n from dpg_catalog.attribute_value v where v.sku_id = s.id or v.product_id = p.id group by v.state) x) end,
    'content', case when s.id is null then null else (select coalesce(jsonb_agg(jsonb_build_object('locale', c.locale, 'status', c.status, 'authored_by', c.authored_by)), '[]'::jsonb) from dpg_catalog.content c where c.product_id = p.id) end,
    'media', case when s.id is null then null else (select coalesce(jsonb_agg(jsonb_build_object('role', m.role, 'status', m.status, 'source', m.source, 'rights', m.rights, 'verified', m.verified, 'kind', m.kind, 'grade', m.hero_grade,
      'delivery', case when m.storage_ref like 'bunny:%' then 'cdn_zone' when m.storage_ref like 'archive:%' then 'archive' when m.url ~ '^https://' then 'external' else 'other' end) order by m.id), '[]'::jsonb)
      from dpg_catalog.media m where m.sku_id = s.id or (m.product_id = p.id and m.sku_id is null)) end,
    'price', case when s.id is null then null else (select jsonb_build_object('status', pr.status, 'has_price', pr.price is not null or pr.sale_price is not null or pr.list_price is not null, 'basis', pr.basis, 'as_of', pr.as_of) from dpg_catalog.price pr where pr.sku_id = s.id) end,
    'voucher', case when s.id is null then null else (select jsonb_build_object('state', v.state, 'amount_vnd', v.amount_vnd) from dpg_catalog.voucher v where v.sku_id = s.id) end,
    'eligibility', case when s.id is null then null else (select jsonb_build_object('data_ready', e.data_ready, 'can_list', e.can_list, 'can_buy', e.can_buy, 'can_quote', e.can_quote) from dpg_catalog.sku_eligibility e where e.sku_id = s.id) end) as item
  from hit h left join dpg_catalog.sku s on s.id = h.sku_id left join dpg_catalog.product p on p.id = s.product_id order by h.seq`

/** Read-only: exact items by brand / market / code (the code may be any of the item's codes). */
export async function m2ItemRead(client, { payloadGzB64, payloadSha256 }) {
  let req
  try { req = JSON.parse(decodePayload(payloadGzB64, payloadSha256)) } catch (error) { if (/^PAYLOAD_/.test(error.message)) throw error; fail('READ_REQUEST_NOT_JSON') }
  const bad = validateReadRequest(req)
  if (bad.length) fail('READ_REQUEST_INVALID', bad.slice(0, 3).join(','))
  const rows = (await client.query(READ_SQL, [JSON.stringify(req.items)])).rows
  return { status: 'read', requested: req.items.length, found: rows.filter((r) => r.item.found).length, items: rows.map((r) => ({ seq: r.seq, ...r.item })) }
}
