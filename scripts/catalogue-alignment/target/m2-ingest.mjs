// Project CA (#618) Foundation: the DIRECT write path of the catalogue for the developer agents (TEST). One small package in, one atomic transaction, nothing printed but counts, states and reasons.
//   m2-ingest-check   validates and DRY-RUNS the package: every check and every write runs, then the transaction is rolled back (nothing is kept, no patch is recorded)
//   m2-ingest         the same package for real: ONE transaction, ONE batch (m2:ingest:<label>), before-images in change_log, replay = no-op, `m2-rollback` undoes it exactly
//   m2-item-read      read-only: the exact items by brand / market / code, with identity, attribute states, content, media, price and eligibility
// A package (`catalogue-ingest/1`) carries ITEM rows (new or existing evidenced items and official options: manufacturer-evidenced OR DPG-only with their legacy provenance), PATCHES of the existing kinds
// (attribute values, content, media metadata incl. reused DPG images and documents, commercial record, dictionary) and STATUS changes (held -> active by objective readiness only; hold; archive). Items are
// written first, then patches, then status, so the patches resolve the items the package creates and an activation is judged on everything the package wrote. The package travels as the pinned payload (gzip + base64, sha256 of the text), the
// same small route as m2-commercial. Nothing here widens a role, bypasses a constraint or touches Production.
import { applyPatch, applyStatusChanges, ingestItems, KINDS, LOCK, PRODUCERS, READINESS_SQL, STATUS_TARGETS, stagePatch } from './patch-engine.mjs'
import { decodePayload } from './pinned-payload.mjs'

export const INGEST_SCHEMA = 'catalogue-ingest/1'
export const READ_SCHEMA = 'catalogue-item-read/1'
const fail = (code, detail = '') => { throw new Error(detail ? `${code}:${detail}` : code) }
const MAX_ITEMS = 500
const MAX_PATCHES = 20
const MAX_PATCH_ROWS = 3000
const MAX_READ = 100
const MAX_STATUS = 500
const MAX_LEGACY = 10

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
const SLUG = /^[A-Za-z0-9][A-Za-z0-9._~%/-]{0,199}$/ // an old DPG slug or path: URL-safe characters only
const codeKey = (v) => String(v ?? '').replace(/\s/g, '').toUpperCase()
const SOURCE_KINDS = { manufacturer: ['product_page', 'catalogue_pdf'], dpg_legacy: ['legacy_export'] }
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const text = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v)

/** Pure: the shape of one item row. Returns reason codes (closed field sets: an unknown field is refused, never ignored). */
export function validateItem(item) {
  const r = []
  const closed = (obj, allowed, path) => { for (const k of Object.keys(obj)) if (!allowed.includes(k)) r.push(`FIELD_NOT_ALLOWED:${path}.${k}`) }
  if (!isObject(item)) return ['ITEM_NOT_AN_OBJECT']
  closed(item, ['brand', 'market', 'source', 'product', 'sku', 'codes', 'legacy'], 'item')
  if (!BRAND.test(item.brand ?? '')) r.push('BRAND_INVALID')
  if (item.market !== undefined && !MARKET.test(item.market)) r.push('MARKET_INVALID')
  if (!isObject(item.product)) r.push('PRODUCT_REQUIRED')
  else {
    closed(item.product, ['product_key', 'official_title', 'display_name', 'expected_display_name', 'type48', 'expected_type48', 'kind', 'expected_kind', 'lifecycle'], 'product')
    if (typeof item.product.product_key !== 'string' || !KEY.test(item.product.product_key)) r.push('PRODUCT_KEY_INVALID')
    for (const f of ['official_title', 'display_name']) if (item.product[f] !== undefined && !text(item.product[f], 300)) r.push(`${f.toUpperCase()}_INVALID`)
    if (item.product.type48 !== undefined && !TYPE48.test(item.product.type48)) r.push('TYPE48_INVALID')
    if (item.product.expected_type48 !== undefined && item.product.expected_type48 !== null && !TYPE48.test(item.product.expected_type48)) r.push('EXPECTED_TYPE48_INVALID')
    if (Object.hasOwn(item.product, 'expected_kind') && (
      !['item', 'set', 'part'].includes(item.product.expected_kind) || !['item', 'set', 'part'].includes(item.product.kind) ||
      !Object.hasOwn(item.product, 'expected_type48') || item.product.type48 === undefined ||
      (item.product.expected_type48 !== null && item.product.kind !== item.product.expected_kind)
    )) r.push('EXPECTED_KIND_REQUIRES_GUARDED_TYPE_FILL')
    if (Object.hasOwn(item.product, 'expected_display_name') && (
      item.product.expected_display_name !== null || !text(item.product.display_name, 300) ||
      Object.keys(item.product).length !== 3 || Object.keys(item).some((key) => !['brand', 'market', 'product'].includes(key))
    )) r.push('EXPECTED_DISPLAY_NAME_REQUIRES_GUARDED_FILL')
    if (item.product.kind !== undefined && !['item', 'set', 'part'].includes(item.product.kind)) r.push('PRODUCT_KIND_INVALID') // kitchen_out_of_scope is never created from here
    if (item.product.lifecycle !== undefined && !['current', 'not_seen', 'archived'].includes(item.product.lifecycle)) r.push('LIFECYCLE_INVALID')
  }
  if (item.source !== undefined) {
    if (!isObject(item.source)) r.push('SOURCE_INVALID')
    else {
      closed(item.source, ['kind', 'authority', 'url', 'version', 'captured_on', 'content_sha256'], 'source')
      // manufacturer evidence is a product page or catalogue PDF; DPG-only evidence is the legacy export of the product row (authority dpg_legacy)
      if (!Object.hasOwn(SOURCE_KINDS, item.source.authority)) r.push('SOURCE_AUTHORITY_INVALID')
      else if (!SOURCE_KINDS[item.source.authority].includes(item.source.kind)) r.push('SOURCE_KIND_INVALID')
      if (typeof item.source.url !== 'string' || !URL_HTTPS.test(item.source.url)) r.push('SOURCE_URL_INVALID')
      if (typeof item.source.content_sha256 !== 'string' || !SHA.test(item.source.content_sha256)) r.push('SOURCE_SHA256_INVALID')
      if (item.source.captured_on !== undefined && !DATE.test(item.source.captured_on)) r.push('SOURCE_CAPTURED_ON_INVALID')
      if (item.source.version !== undefined && !text(item.source.version, 80)) r.push('SOURCE_VERSION_INVALID')
    }
  }
  if (item.sku !== undefined) {
    if (!isObject(item.sku)) r.push('SKU_INVALID')
    else {
      closed(item.sku, ['mfr_code', 'option_label', 'expected_option_label', 'is_option', 'dimensions', 'regroup'], 'sku')
      if (typeof item.sku.mfr_code !== 'string' || !CODE.test(item.sku.mfr_code) || /#PARENT$/i.test(item.sku.mfr_code)) r.push('MFR_CODE_INVALID')
      if (item.sku.option_label !== undefined && !text(item.sku.option_label, 120)) r.push('OPTION_LABEL_INVALID')
      if (Object.hasOwn(item.sku, 'expected_option_label') && (
        item.sku.expected_option_label !== null || !text(item.sku.option_label, 120) ||
        Object.keys(item.sku).length !== 3 || Object.keys(item.product ?? {}).length !== 1 ||
        Object.keys(item).some((key) => !['brand', 'market', 'product', 'sku'].includes(key))
      )) r.push('EXPECTED_OPTION_LABEL_REQUIRES_FILL_ONLY')
      if (item.sku.is_option !== undefined && typeof item.sku.is_option !== 'boolean') r.push('IS_OPTION_INVALID')
      if (item.sku.dimensions !== undefined && !text(item.sku.dimensions, 200)) r.push('DIMENSIONS_INVALID')
      if (item.sku.regroup !== undefined) { // move this option to the Card of this row: names the Card it leaves and why (evidence), nothing else
        if (!isObject(item.sku.regroup)) r.push('REGROUP_INVALID')
        else {
          closed(item.sku.regroup, ['from_product_key', 'reason'], 'regroup')
          if (typeof item.sku.regroup.from_product_key !== 'string' || !KEY.test(item.sku.regroup.from_product_key)) r.push('REGROUP_FROM_INVALID')
          if (!text(item.sku.regroup.reason, 300)) r.push('REGROUP_REASON_REQUIRED')
        }
      }
    }
  }
  if (item.codes !== undefined) {
    if (!isObject(item.sku)) r.push('CODES_REQUIRE_SKU')
    if (!Array.isArray(item.codes) || !item.codes.length || item.codes.length > 20) r.push('CODES_INVALID')
    else for (const c of item.codes) {
      if (!isObject(c)) { r.push('CODE_INVALID'); continue }
      closed(c, ['raw_code', 'role', 'move_from'], 'codes')
      if (typeof c.raw_code !== 'string' || !CODE.test(c.raw_code) || /#PARENT$/i.test(c.raw_code)) r.push('RAW_CODE_INVALID')
      if (c.role !== undefined && !['primary', 'page_title', 'system_code', 'legacy_dpg'].includes(c.role)) r.push('CODE_ROLE_INVALID')
      if (c.move_from !== undefined && (typeof c.move_from !== 'string' || !CODE.test(c.move_from))) r.push('MOVE_FROM_INVALID')
      // the identity code of the option (its mfr_code) is always its `primary` code: an alias never takes that role away, and the identity code never moves
      if (isObject(item.sku) && codeKey(c.raw_code) === codeKey(item.sku.mfr_code) && ((c.role ?? 'primary') !== 'primary' || c.move_from !== undefined)) r.push('MFR_CODE_MUST_STAY_PRIMARY')
    }
  }
  if (item.legacy !== undefined) { // the exact link(s) of this option to its legacy DPG product row(s): old id + old slug = the old-to-new mapping, kept as data
    if (!isObject(item.sku)) r.push('LEGACY_REQUIRES_SKU')
    if (!Array.isArray(item.legacy) || !item.legacy.length || item.legacy.length > MAX_LEGACY) r.push('LEGACY_INVALID')
    else item.legacy.forEach((l) => {
      if (!isObject(l)) { r.push('LEGACY_ROW_INVALID'); return }
      closed(l, ['legacy_product_id', 'legacy_slug', 'match', 'rule'], 'legacy')
      if (!Number.isInteger(l.legacy_product_id) || l.legacy_product_id <= 0 || l.legacy_product_id > 2147483647) r.push('LEGACY_PRODUCT_ID_INVALID')
      if (typeof l.legacy_slug !== 'string' || !SLUG.test(l.legacy_slug)) r.push('LEGACY_SLUG_INVALID')
      if (!['exact', 'adapter_rule', 'review'].includes(l.match)) r.push('LEGACY_MATCH_INVALID')
      if (!text(l.rule, 200)) r.push('LEGACY_RULE_REQUIRED')
    })
  }
  return r
}

/** Pure: one status change: ONE exact option and the status it moves to, with the reason (audit text). Activation is judged by the engine's objective rules, never by this row. */
export function validateStatusChange(c) {
  const r = []
  if (!isObject(c)) return ['STATUS_CHANGE_NOT_AN_OBJECT']
  for (const k of Object.keys(c)) if (!['brand', 'market', 'mfr_code', 'to', 'reason'].includes(k)) r.push(`FIELD_NOT_ALLOWED:status_changes.${k}`)
  if (!BRAND.test(c.brand ?? '')) r.push('BRAND_INVALID')
  if (c.market !== undefined && !MARKET.test(c.market)) r.push('MARKET_INVALID')
  if (typeof c.mfr_code !== 'string' || !CODE.test(c.mfr_code)) r.push('MFR_CODE_INVALID')
  if (!STATUS_TARGETS.includes(c.to)) r.push('STATUS_TARGET_INVALID')
  if (!text(c.reason, 300)) r.push('STATUS_REASON_REQUIRED')
  return r
}

/** Pure: the shape of a whole package. Returns [{ stage, seq?, reason }]; empty = valid. */
export function validatePackage(pkg) {
  const e = []
  if (!isObject(pkg)) return [{ stage: 'package', reason: 'PACKAGE_NOT_AN_OBJECT' }]
  for (const k of Object.keys(pkg)) if (!['schema', 'label', 'producer', 'items', 'patches', 'status_changes'].includes(k)) e.push({ stage: 'package', reason: `FIELD_NOT_ALLOWED:${k}` })
  if (pkg.schema !== INGEST_SCHEMA) e.push({ stage: 'package', reason: 'SCHEMA_INVALID' })
  if (typeof pkg.label !== 'string' || !LABEL.test(pkg.label)) e.push({ stage: 'package', reason: 'LABEL_INVALID' })
  if (!PRODUCERS.includes(pkg.producer)) e.push({ stage: 'package', reason: 'PRODUCER_INVALID' })
  const items = pkg.items ?? []
  const patches = pkg.patches ?? []
  const changes = pkg.status_changes ?? []
  if (!Array.isArray(items) || items.length > MAX_ITEMS) e.push({ stage: 'package', reason: 'ITEMS_INVALID' })
  if (!Array.isArray(patches) || patches.length > MAX_PATCHES) e.push({ stage: 'package', reason: 'PATCHES_INVALID' })
  if (!Array.isArray(changes) || changes.length > MAX_STATUS) e.push({ stage: 'package', reason: 'STATUS_CHANGES_INVALID' })
  if (e.length) return e
  if (!items.length && !patches.length && !changes.length) return [{ stage: 'package', reason: 'PACKAGE_EMPTY' }]
  changes.forEach((c, i) => { for (const reason of validateStatusChange(c)) e.push({ stage: 'status', seq: i, reason }) })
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

// A committed guarded update may replay only while the exact Product still
// has the committed values. A missing Product is never a valid base.
function isGuardedProductUpdate(item) {
  if (Object.keys(item).some((key) => !['brand', 'market', 'product'].includes(key))) return false
  const product = item.product
  const fields = Object.keys(product).length
  if (Object.hasOwn(product, 'expected_display_name')) return true // shape checked before opening the transaction
  return Object.hasOwn(product, 'expected_type48') && product.type48 &&
    (fields === 3 || (fields === 5 && product.kind && product.expected_kind))
}

async function checkGuardedProductUpdates(client, pkg, batchRef) {
  const items = pkg.items ?? []
  if (!items.length || pkg.patches?.length || pkg.status_changes?.length || !items.every(isGuardedProductUpdate)) return null

  const { rows } = await client.query(`select requested.seq::int - 1 as seq,
      p.id is not null as found, requested.item->'product' ? 'expected_display_name' as name_fill,
      case when requested.item->'product' ? 'expected_display_name'
        then p.display_name is not distinct from requested.item#>>'{product,display_name}'
        else p.type48 is not distinct from requested.item#>>'{product,type48}'
          and (not (requested.item->'product' ? 'kind') or p.kind is not distinct from requested.item#>>'{product,kind}')
      end as matches,
      exists (select 1 from dpg_catalog.import_batch
              where label = $2 and input_sha256 = $3 and state = 'applied') as applied
    from jsonb_array_elements($1::jsonb) with ordinality as requested(item, seq)
    left join dpg_catalog.product p on p.brand = requested.item->>'brand'
      and p.market = coalesce(requested.item->>'market', 'VN')
      and p.product_key = requested.item#>>'{product,product_key}'
    order by requested.seq`, [JSON.stringify(items), batchRef.label, batchRef.inputSha])
  const applied = rows[0].applied
  const reasons = rows.flatMap((row) => {
    const field = row.name_fill ? 'NAME' : 'TYPE'
    if (!row.found) return [{ seq: row.seq, reason: `PRODUCT_${field}_TARGET_MISSING`, part: 'product' }]
    return applied && !row.matches ? [{ seq: row.seq, reason: `PRODUCT_${field}_STALE_BASE`, part: 'product' }] : []
  })
  return { replay: applied && !reasons.length, reasons }
}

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
    const guardedProducts = await checkGuardedProductUpdates(client, pkg, batchRef)
    if (guardedProducts?.reasons.length) {
      await client.query('rollback')
      return { ...rejected('items', guardedProducts.reasons), dry_run: dryRun }
    }
    if (guardedProducts?.replay) {
      await client.query(dryRun ? 'rollback' : 'commit')
      const stages = [{ stage: 'items', rows: pkg.items.length, changed: 0, parts: [] }]
      return dryRun
        ? { status: 'validated', dry_run: true, package: pkg.label, would_change: false, stages }
        : { status: 'applied', package: pkg.label, noop: true, batch_id: null, stages }
    }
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
    const changes = pkg.status_changes ?? []
    if (changes.length) {
      const res = await applyStatusChanges(client, changes, batchRef)
      log({ step: 'status', rows: changes.length, changed: res.changed, activated: res.activated })
      if (res.reasons.length) { await client.query('rollback'); return { ...rejected('status', res.reasons), dry_run: dryRun } }
      stages.push({ stage: 'status', rows: changes.length, changed: res.changed, activated: res.activated, held: res.held, archived: res.archived })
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

/** Pure: the read request. `{ schema: 'catalogue-item-read/1', items: [{ brand, market?, code } | { legacy_slug, brand? } | { legacy_product_id, brand? }] }` (exactly one lookup key per item) */
export function validateReadRequest(req) {
  if (!isObject(req) || req.schema !== READ_SCHEMA || !Array.isArray(req.items) || !req.items.length || req.items.length > MAX_READ) return ['READ_REQUEST_INVALID']
  const r = []
  req.items.forEach((x, i) => {
    const bad = () => r.push(`ITEM_${i + 1}_INVALID`)
    if (!isObject(x) || (x.market !== undefined && !MARKET.test(x.market)) || (x.brand !== undefined && !BRAND.test(x.brand))) return bad()
    const keys = ['code', 'legacy_slug', 'legacy_product_id'].filter((k) => x[k] !== undefined)
    if (keys.length !== 1) return bad()
    if (keys[0] === 'code' && (x.brand === undefined || typeof x.code !== 'string' || !READ_CODE.test(x.code))) return bad() // a code is only unique inside a brand
    if (keys[0] === 'legacy_slug' && (typeof x.legacy_slug !== 'string' || !SLUG.test(x.legacy_slug))) return bad()
    if (keys[0] === 'legacy_product_id' && (!Number.isInteger(x.legacy_product_id) || x.legacy_product_id <= 0 || x.legacy_product_id > 2147483647)) return bad()
  })
  return r
}

const READ_SQL = `
  with q as (select ordinality::int as seq, value->>'brand' as brand, coalesce(value->>'market', 'VN') as market, upper(regexp_replace(value->>'code', '\\s', '', 'g')) as code_key,
               value->>'legacy_slug' as legacy_slug, (value->>'legacy_product_id')::integer as legacy_product_id
             from jsonb_array_elements($1::jsonb) with ordinality),
  hit as (select q.seq, x.sku_id from q left join lateral (
      select c.sku_id from dpg_catalog.code c where q.code_key is not null and c.brand = q.brand and c.market = q.market and c.code_key = q.code_key
      union
      select l.sku_id from dpg_catalog.legacy_link l join dpg_catalog.sku k on k.id = l.sku_id
        where (q.legacy_slug is not null and l.legacy_slug = q.legacy_slug or q.legacy_product_id is not null and l.legacy_product_id = q.legacy_product_id) and (q.brand is null or k.brand = q.brand and k.market = q.market)) x on true)
  select h.seq, jsonb_build_object(
    'found', s.id is not null,
    'sku_id', s.id::text,
    'identity', case when s.id is null then null else jsonb_build_object('brand', s.brand, 'market', s.market, 'mfr_code', s.mfr_code, 'option_label', s.option_label, 'is_option', s.is_option, 'status', s.status,
      'product_key', p.product_key, 'type48', p.type48, 'kind', p.kind, 'lifecycle', p.lifecycle, 'has_title', coalesce(p.display_name, p.official_title) is not null,
      'source', (select jsonb_build_object('kind', d.kind, 'authority', d.authority, 'url', d.url, 'captured_on', d.captured_on) from dpg_catalog.source_document d where d.id = p.source_document_id),
      'codes', (select coalesce(jsonb_agg(jsonb_build_object('raw_code', c.raw_code, 'role', c.role) order by c.id), '[]'::jsonb) from dpg_catalog.code c where c.sku_id = s.id)) end,
    'legacy', case when s.id is null then null else (select coalesce(jsonb_agg(jsonb_build_object('legacy_product_id', l.legacy_product_id, 'legacy_slug', l.legacy_slug, 'match', l.match, 'rule', l.rule) order by l.legacy_product_id), '[]'::jsonb)
      from dpg_catalog.legacy_link l where l.sku_id = s.id) end,
    'attributes', case when s.id is null then null else (select coalesce(jsonb_object_agg(x.state, x.n), '{}'::jsonb) from (select v.state, count(*) as n from dpg_catalog.attribute_value v where v.sku_id = s.id or v.product_id = p.id group by v.state) x) end,
    'content', case when s.id is null then null else (select coalesce(jsonb_agg(jsonb_build_object('locale', c.locale, 'status', c.status, 'authored_by', c.authored_by)), '[]'::jsonb) from dpg_catalog.content c where c.product_id = p.id) end,
    'media', case when s.id is null then null else (select coalesce(jsonb_agg(jsonb_build_object('role', m.role, 'status', m.status, 'source', m.source, 'rights', m.rights, 'verified', m.verified, 'kind', m.kind, 'grade', m.hero_grade,
      'delivery', case when m.storage_ref like 'bunny:%' then 'cdn_zone' when m.storage_ref like 'archive:%' then 'archive' when m.url ~ '^https://' then 'external' else 'other' end)
      || case when m.role in ('technical', 'description') then jsonb_build_object('url', m.url) else '{}'::jsonb end order by m.id), '[]'::jsonb)
      from dpg_catalog.media m where m.sku_id = s.id or (m.product_id = p.id and m.sku_id is null)) end,
    'price', case when s.id is null then null else (select jsonb_build_object('status', pr.status, 'has_price', pr.price is not null or pr.sale_price is not null or pr.list_price is not null, 'basis', pr.basis, 'as_of', pr.as_of) from dpg_catalog.price pr where pr.sku_id = s.id) end,
    'voucher', case when s.id is null then null else (select jsonb_build_object('state', v.state, 'amount_vnd', v.amount_vnd) from dpg_catalog.voucher v where v.sku_id = s.id) end,
    'eligibility', case when s.id is null then null else (select jsonb_build_object('data_ready', e.data_ready, 'can_list', e.can_list, 'can_buy', e.can_buy, 'can_quote', e.can_quote) from dpg_catalog.sku_eligibility e where e.sku_id = s.id) end) as item
  from hit h left join dpg_catalog.sku s on s.id = h.sku_id left join dpg_catalog.product p on p.id = s.product_id order by h.seq, s.mfr_code`

/** Read-only: exact items by brand / market / code (the code may be any of the item's codes). */
export async function m2ItemRead(client, { payloadGzB64, payloadSha256 }) {
  let req
  try { req = JSON.parse(decodePayload(payloadGzB64, payloadSha256)) } catch (error) { if (/^PAYLOAD_/.test(error.message)) throw error; fail('READ_REQUEST_NOT_JSON') }
  const bad = validateReadRequest(req)
  if (bad.length) fail('READ_REQUEST_INVALID', bad.slice(0, 3).join(','))
  const rows = (await client.query(READ_SQL, [JSON.stringify(req.items)])).rows
  const ids = [...new Set(rows.filter((r) => r.item.found).map((r) => r.item.sku_id))]
  // what stands between an option and `active` (the engine's own rules; empty = a status change to active would pass), so an agent can decide before it writes
  const blockers = new Map(ids.length ? (await client.query(READINESS_SQL, [ids])).rows.map((x) => [x.sku_id, x.blockers]) : [])
  return {
    status: 'read', requested: req.items.length, found: rows.filter((r) => r.item.found).length,
    items: rows.map((r) => {
      const { sku_id: id, ...item } = r.item
      return { seq: r.seq, ...item, readiness: id ? { blockers: blockers.get(id) ?? [], activatable: item.identity.status === 'held' && !(blockers.get(id) ?? []).length } : null }
    }),
  }
}
