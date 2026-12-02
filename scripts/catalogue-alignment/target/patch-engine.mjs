// Project CA (#618) M2.1: the set-based, incremental write path of the catalogue (TEST). Replaces the row-by-row importer for everything after M1.
// A PATCH is a versioned list of {key, payload} rows with a manifest hash. stagePatch stores it; applyPatch resolves the exact keys to canonical ids
// and writes it in a handful of set-based statements inside ONE transaction (atomic batch): duplicate keys are checked, the before-image of every row
// that changes goes to change_log, replaying the same manifest changes nothing, and rollbackBatchSet undoes the latest batch exactly (set-based too).
// No routine lives in the database (the accepted M1 security model has none): this module only sends fixed SQL templates, a few statements per call,
// so it costs a handful of round trips whatever the size (the engineering lane is ~175 ms from TEST). Never prints row content.
import { createHash } from 'node:crypto'

const fail = (code, detail = '') => { throw new Error(detail ? `${code}:${detail}` : code) }
const LOCK = "select pg_advisory_xact_lock(hashtext('dpg_catalog.import'))" // the importer's lock: one writer at a time
const CHUNK_ROWS = 3000
const IDENT = /^[a-z][a-z0-9_]*$/
const ident = (n) => { if (!IDENT.test(n)) fail('IDENTIFIER_INVALID', n); return n }

export const PRODUCERS = Object.freeze(['claude', 'codex'])

/** Stable JSON (sorted keys) so the same content always hashes the same. */
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  return `{${Object.keys(value).sort().filter((k) => value[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`
}
export const manifestSha256 = (kind, version, rows) => createHash('sha256').update(canonicalJson({ kind, version, rows })).digest('hex')

// ---------------------------------------------------------------- kinds
// Each kind: the target table, its natural key (as columns of the resolved incoming rows), its payload columns (what a patch may change) and the SQL that
// resolves a patch's exact keys to canonical ids. `pk` is the primary key used for the change log and the rollback. Resolution failures REJECT the patch.
const J = (col, type) => `(r.payload->>'${col}')::${type}`
const JB = (col) => `nullif(r.payload->'${col}', 'null'::jsonb)` // a JSON null is not a SQL NULL: the constraints (and 'known needs a value') must see a real NULL
const SKU_JOIN = `left join dpg_catalog.sku s on r.key ? 'mfr_code' and s.brand = r.key->>'brand' and s.market = coalesce(r.key->>'market', 'VN') and s.mfr_code = r.key->>'mfr_code'`
const PRODUCT_JOIN = (alias, cond) => `left join dpg_catalog.product ${alias} on ${cond} and ${alias}.brand = r.key->>'brand' and ${alias}.market = coalesce(r.key->>'market', 'VN') and ${alias}.product_key = r.key->>'product_key'`

export const KINDS = Object.freeze({
  attribute_def: {
    table: 'attribute_def', pk: ['key'], natural: ['key'], cols: ['label_vi', 'scope', 'value_type', 'unit', 'enum_values', 'filterable', 'display_order', 'note'],
    rawSql: `select r.seq, r.key->>'key' as key, r.payload->>'label_vi' as label_vi, r.payload->>'scope' as scope, r.payload->>'value_type' as value_type, r.payload->>'unit' as unit,
      ${JB('enum_values')} as enum_values, coalesce(${J('filterable', 'boolean')}, false) as filterable, coalesce(${J('display_order', 'integer')}, 100) as display_order, r.payload->>'note' as note,
      true as resolved from dpg_catalog.patch_row r where r.patch_id = $1`,
  },
  attribute_applicability: {
    table: 'attribute_applicability', pk: ['type48', 'attribute_key'], natural: ['type48', 'attribute_key'], cols: ['requirement'],
    rawSql: `select r.seq, r.key->>'type48' as type48, r.key->>'attribute_key' as attribute_key, r.payload->>'requirement' as requirement,
      exists (select 1 from dpg_catalog.attribute_def d where d.key = r.key->>'attribute_key') as resolved from dpg_catalog.patch_row r where r.patch_id = $1`,
  },
  attribute_value: {
    table: 'attribute_value', pk: ['id'], natural: ['sku_id', 'product_id', 'attribute_key', 'source'],
    cols: ['state', 'value_text', 'value_num', 'value_unit', 'value_json', 'raw_text', 'evidence'], hasBatch: true, hasUpdatedAt: true,
    conflictTarget: null, // two partial unique indexes: chosen per target kind below
    rawSql: `select r.seq, s.id as sku_id, p.id as product_id, r.key->>'attribute_key' as attribute_key, r.key->>'source' as source, coalesce(r.payload->>'state', 'known') as state,
      r.payload->>'value_text' as value_text, ${J('value_num', 'numeric')} as value_num, r.payload->>'value_unit' as value_unit, ${JB('value_json')} as value_json,
      r.payload->>'raw_text' as raw_text, coalesce(${JB('evidence')}, '{}'::jsonb) as evidence,
      (case when r.key ? 'mfr_code' then s.id is not null else p.id is not null end)
        and exists (select 1 from dpg_catalog.attribute_def d where d.key = r.key->>'attribute_key' and d.scope = (case when r.key ? 'mfr_code' then 'sku' else 'card' end)) as resolved
      from dpg_catalog.patch_row r ${SKU_JOIN} ${PRODUCT_JOIN('p', "not (r.key ? 'mfr_code')")} where r.patch_id = $1`,
    // a KNOWN value must match the dictionary type: text needs text; number needs a number in the canonical unit; boolean is 'true'/'false'; enum is one of the verified
    // values; dimensions and range are JSON objects in the canonical unit. Conflict and unknown rows carry no value to check.
    extraReject: `select i.seq, 'VALUE_TYPE_MISMATCH' as reason from _incoming i join dpg_catalog.attribute_def d on d.key = i.attribute_key
      where i.state = 'known' and not coalesce(
        (d.value_type = 'text' and i.value_text is not null)
        or (d.value_type = 'number' and i.value_num is not null and i.value_unit is not distinct from d.unit)
        or (d.value_type = 'boolean' and i.value_text in ('true', 'false'))
        or (d.value_type = 'enum' and exists (select 1 from jsonb_array_elements(d.enum_values) e where e->>'value' = i.value_text))
        or (d.value_type in ('dimensions', 'range') and jsonb_typeof(i.value_json) = 'object' and i.value_unit is not distinct from d.unit), false)`, // NULL = not valid: three-valued logic must not let a missing value through
  },
  content: {
    table: 'content', pk: ['id'], natural: ['product_id', 'locale'], hasBatch: true, hasUpdatedAt: true,
    cols: ['title', 'short_description', 'long_description', 'highlights', 'selection_guide', 'install_guide', 'seo_title', 'seo_description', 'image_alt', 'status', 'authored_by', 'evidence'],
    rawSql: `select r.seq, p.id as product_id, coalesce(r.key->>'locale', 'vi') as locale, r.payload->>'title' as title, r.payload->>'short_description' as short_description,
      r.payload->>'long_description' as long_description, ${JB('highlights')} as highlights, r.payload->>'selection_guide' as selection_guide, r.payload->>'install_guide' as install_guide,
      r.payload->>'seo_title' as seo_title, r.payload->>'seo_description' as seo_description, ${JB('image_alt')} as image_alt, coalesce(r.payload->>'status', 'draft') as status,
      r.payload->>'authored_by' as authored_by, coalesce(${JB('evidence')}, '{}'::jsonb) as evidence, p.id is not null as resolved
      from dpg_catalog.patch_row r ${PRODUCT_JOIN('p', 'true')} where r.patch_id = $1`,
  },
  voucher: {
    table: 'voucher', pk: ['id'], natural: ['sku_id'], hasBatch: true, hasUpdatedAt: true,
    cols: ['amount_vnd', 'state', 'reason', 'stacking', 'applies_to', 'conditions', 'source', 'legacy_product_id', 'price_status', 'as_of'],
    rawSql: `select r.seq, s.id as sku_id, ${J('amount_vnd', 'bigint')} as amount_vnd, r.payload->>'state' as state, r.payload->>'reason' as reason, coalesce(r.payload->>'stacking', 'single_use') as stacking,
      coalesce(r.payload->>'applies_to', 'retail_cart') as applies_to, r.payload->>'conditions' as conditions, coalesce(r.payload->>'source', 'dpg_legacy') as source,
      ${J('legacy_product_id', 'integer')} as legacy_product_id, r.payload->>'price_status' as price_status, ${J('as_of', 'timestamptz')} as as_of, s.id is not null as resolved
      from dpg_catalog.patch_row r ${SKU_JOIN} where r.patch_id = $1`,
    // a valid voucher must be smaller than the selling price of the same exact SKU (deterministic money check, never an AI value)
    extraReject: `select i.seq, 'VOUCHER_NOT_BELOW_PRICE' as reason from _incoming i left join dpg_catalog.price p on p.sku_id = i.sku_id and p.status = 'valid'
      where i.state = 'valid' and (p.sku_id is null or i.amount_vnd >= coalesce(p.price, p.sale_price, p.list_price))`,
  },
})

const tableOf = (spec) => `dpg_catalog.${ident(spec.table)}`
const eqNatural = (spec, a, b) => spec.natural.map((c) => `${a}.${c} is not distinct from ${b}.${c}`).join(' and ')
const colList = (spec) => spec.cols.join(', ')
const rowOf = (alias, cols) => `(${cols.map((c) => `${alias}.${c}`).join(', ')})`

/** The conflict clause: attribute_value has two partial unique indexes (SKU scope and Card scope), so it is applied in two statements by target kind. */
function upsertSqls(spec) {
  const t = tableOf(spec)
  const targets = spec.table === 'attribute_value'
    ? [{ where: 'i.sku_id is not null', conflict: '(sku_id, attribute_key, source) where sku_id is not null' }, { where: 'i.product_id is not null', conflict: '(product_id, attribute_key, source) where product_id is not null' }]
    : [{ where: 'true', conflict: `(${spec.natural.join(', ')})` }]
  const insertCols = [...spec.natural.filter((c) => !spec.cols.includes(c)), ...spec.cols]
  const pkJson = (a) => `jsonb_build_object(${spec.pk.map((c) => `'${c}', ${a}.${c}`).join(', ')})`
  return targets.map(({ where, conflict }) => `
    with log_upd as (
      insert into dpg_catalog.change_log (batch_id, table_name, row_pk, op, before)
      select $1, '${spec.table}', ${pkJson('t')}, 'update', to_jsonb(t)
      from _incoming i join ${t} t on ${eqNatural(spec, 't', 'i')}
      where ${where} and ${rowOf('t', spec.cols)} is distinct from ${rowOf('i', spec.cols)}
      returning 1),
    up as (
      insert into ${t} (${insertCols.join(', ')}${spec.hasBatch ? ', batch_id' : ''})
      select ${insertCols.map((c) => `i.${c}`).join(', ')}${spec.hasBatch ? ', $1' : ''} from _incoming i where ${where}
      on conflict ${conflict} do update set ${spec.cols.map((c) => `${c} = excluded.${c}`).join(', ')}${spec.hasBatch ? ', batch_id = $1' : ''}${spec.hasUpdatedAt ? ', updated_at = now()' : ''}
      where ${rowOf(spec.table, spec.cols)} is distinct from ${rowOf('excluded', spec.cols)}
      returning ${spec.pk.join(', ')}, (xmax = 0) as inserted),
    log_ins as (
      insert into dpg_catalog.change_log (batch_id, table_name, row_pk, op, before)
      select $1, '${spec.table}', ${pkJson('up')}, 'insert', null from up where up.inserted
      returning 1)
    select (select count(*)::int from log_upd) as updated, (select count(*)::int from log_ins) as inserted`)
}

/** Stage a patch: store its rows (bulk) under a manifest hash. Re-staging the same content returns the existing patch (a rolled-back one is reopened). */
export async function stagePatch(client, { kind, producer, label, version, rows }) {
  if (!Object.hasOwn(KINDS, kind)) fail('PATCH_KIND_NOT_SUPPORTED', kind)
  if (!PRODUCERS.includes(producer)) fail('PATCH_PRODUCER_INVALID')
  if (!Array.isArray(rows) || !rows.length || rows.length > 100000) fail('PATCH_ROWS_INVALID')
  if (!rows.every((r) => r && typeof r === 'object' && r.key && typeof r.key === 'object' && !Array.isArray(r.key) && r.payload && typeof r.payload === 'object' && !Array.isArray(r.payload))) fail('PATCH_ROW_SHAPE_INVALID')
  const manifest = manifestSha256(kind, version, rows)
  const found = (await client.query('select id::int as id, status from dpg_catalog.patch where manifest_sha256 = $1', [manifest])).rows[0]
  if (found) {
    if (found.status === 'rolled_back') await client.query(`update dpg_catalog.patch set status = 'staged', applied_batch_id = null, applied_at = null, result = null where id = $1`, [found.id])
    return { id: found.id, manifest_sha256: manifest, existing: true, status: found.status === 'rolled_back' ? 'staged' : found.status }
  }
  await client.query('begin')
  try {
    await client.query(LOCK)
    const id = (await client.query(`insert into dpg_catalog.patch (kind, producer, manifest_sha256, version, label, row_count) values ($1,$2,$3,$4,$5,$6) returning id::int as id`, [kind, producer, manifest, version, label, rows.length])).rows[0].id
    for (let offset = 0; offset < rows.length; offset += CHUNK_ROWS) {
      await client.query(`insert into dpg_catalog.patch_row (patch_id, seq, key, payload) select $1, $2::int + t.ord::int - 1, t.e->'key', t.e->'payload' from jsonb_array_elements($3::jsonb) with ordinality as t(e, ord)`,
        [id, offset, JSON.stringify(rows.slice(offset, offset + CHUNK_ROWS))])
    }
    await client.query('commit')
    return { id, manifest_sha256: manifest, existing: false, status: 'staged' }
  } catch (error) { await client.query('rollback').catch(() => {}); throw error }
}

async function reject(client, patchId, reasons) {
  await client.query(`update dpg_catalog.patch set status = 'rejected', result = $2::jsonb where id = $1`, [patchId, JSON.stringify({ rejected: reasons.slice(0, 50), total: reasons.length })])
}

/** Apply a staged patch as ONE atomic batch. Returns { status: 'applied'|'rejected', ... }; infrastructure errors throw and leave nothing behind. */
export async function applyPatch(client, patchId) {
  await client.query('begin')
  try {
    await client.query(LOCK)
    const p = (await client.query('select id::int as id, kind, manifest_sha256, label, status from dpg_catalog.patch where id = $1 for update', [patchId])).rows[0]
    if (!p) fail('PATCH_NOT_FOUND')
    if (p.status === 'applied') { await client.query('commit'); return { status: 'applied', noop: true, patch_id: p.id } }
    if (p.status !== 'staged') fail('PATCH_NOT_STAGED', p.status)
    const spec = KINDS[p.kind]
    if (!spec) fail('PATCH_KIND_NOT_SUPPORTED', p.kind)
    if (!Number.isInteger(p.id)) fail('PATCH_ID_INVALID')
    await client.query(`create temp table _raw on commit drop as ${spec.rawSql.replaceAll('$1', String(p.id))}`) // utility statement: the validated integer id is inlined
    const reasons = []
    const unresolved = (await client.query('select seq from _raw where not coalesce(resolved, false) order by seq limit 50')).rows
    for (const r of unresolved) reasons.push({ seq: r.seq, reason: 'KEY_NOT_RESOLVED' })
    if (!reasons.length) {
      const nk = spec.natural.join(', ')
      const payloadRow = `row(${spec.cols.join(', ')})`
      const dup = (await client.query(`select min(seq) as seq from _raw group by ${nk} having count(*) > 1 and count(distinct ${payloadRow}::text) > 1 limit 50`)).rows
      for (const r of dup) reasons.push({ seq: r.seq, reason: 'DUPLICATE_KEY_WITH_DIFFERENT_PAYLOAD' })
    }
    if (!reasons.length) {
      await client.query(`create temp table _incoming on commit drop as select distinct on (${spec.natural.join(', ')}) * from _raw order by ${spec.natural.join(', ')}, seq desc`)
      if (spec.extraReject) for (const r of (await client.query(spec.extraReject)).rows) reasons.push({ seq: r.seq, reason: r.reason })
    }
    if (reasons.length) { await client.query('rollback'); await client.query('begin'); await reject(client, p.id, reasons); await client.query('commit'); return { status: 'rejected', patch_id: p.id, rejected: reasons.slice(0, 50), total: reasons.length } }
    const changed = (await client.query(`select count(*)::int as n from _incoming i left join ${tableOf(spec)} t on ${eqNatural(spec, 't', 'i')} where t.${spec.pk[0]} is null or ${rowOf('t', spec.cols)} is distinct from ${rowOf('i', spec.cols)}`)).rows[0].n
    if (!changed) {
      await client.query(`update dpg_catalog.patch set status = 'applied', applied_at = now(), result = $2::jsonb where id = $1`, [p.id, JSON.stringify({ noop: true, rows: 0 })])
      await client.query('commit')
      return { status: 'applied', noop: true, patch_id: p.id }
    }
    const batch = (await client.query(`insert into dpg_catalog.import_batch (label, input_sha256) values ($1, $2) returning id::text as id`, [`m2:${p.kind}:${p.label}`.slice(0, 200), p.manifest_sha256])).rows[0].id
    let inserted = 0, updated = 0
    for (const sql of upsertSqls(spec)) { const r = (await client.query(sql, [batch])).rows[0]; inserted += r.inserted; updated += r.updated }
    const result = { inserted, updated, rows: changed }
    await client.query(`update dpg_catalog.patch set status = 'applied', applied_batch_id = $2, applied_at = now(), result = $3::jsonb where id = $1`, [p.id, batch, JSON.stringify(result)])
    await client.query('commit')
    return { status: 'applied', patch_id: p.id, batch_id: batch, ...result }
  } catch (error) {
    await client.query('rollback').catch(() => {})
    // a database constraint (check, foreign key) refused a row: the batch is gone with the transaction; the patch is marked rejected with the constraint name only
    if (/^23/.test(error.code ?? '')) {
      const reason = { reason: 'CONSTRAINT_VIOLATION', code: error.code, constraint: error.constraint ?? null, table: error.table ?? null }
      await client.query('begin'); await reject(client, patchId, [reason]); await client.query('commit')
      return { status: 'rejected', patch_id: patchId, rejected: [reason], total: 1 }
    }
    throw error
  }
}

// Foreign-key safe undo order for the tables the engine writes (children first).
const UNDO_ORDER = ['voucher', 'content', 'attribute_value', 'attribute_applicability', 'attribute_def']

/** Undo ONE applied batch, set-based. Only the latest applied batch may be undone (same rule as the M1 importer). */
export async function rollbackBatchSet(client, batchId) {
  await client.query('begin')
  try {
    await client.query(LOCK)
    const latest = (await client.query(`select max(id)::text as id from dpg_catalog.import_batch where state = 'applied'`)).rows[0].id
    if (String(batchId) !== latest) fail('NOT_LATEST_BATCH', `latest=${latest}`)
    const tables = (await client.query('select distinct table_name from dpg_catalog.change_log where batch_id = $1', [batchId])).rows.map((r) => r.table_name)
    const unknown = tables.filter((t) => !UNDO_ORDER.includes(t))
    if (unknown.length) fail('BATCH_TOUCHES_TABLES_OUTSIDE_THE_PATCH_ENGINE', unknown.join(','))
    const counts = {}
    for (const t of UNDO_ORDER.filter((x) => tables.includes(x))) {
      const spec = Object.values(KINDS).find((k) => k.table === t)
      const cols = (await client.query(`select column_name as c from information_schema.columns where table_schema = 'dpg_catalog' and table_name = $1 and is_generated = 'NEVER' order by ordinal_position`, [ident(t)])).rows.map((r) => ident(r.c))
      const setCols = cols.filter((c) => !spec.pk.includes(c))
      const pkEq = spec.pk.map((c) => `x.${c} = r.${c}`).join(' and ')
      const upd = await client.query(`update dpg_catalog.${t} x set ${setCols.map((c) => `${c} = r.${c}`).join(', ')}
        from dpg_catalog.change_log l, lateral jsonb_populate_record(null::dpg_catalog.${t}, l.before) r where l.batch_id = $1 and l.table_name = $2 and l.op = 'update' and ${pkEq}`, [batchId, t])
      const del = await client.query(`delete from dpg_catalog.${t} x using dpg_catalog.change_log l, lateral jsonb_populate_record(null::dpg_catalog.${t}, l.row_pk) r
        where l.batch_id = $1 and l.table_name = $2 and l.op = 'insert' and ${pkEq}`, [batchId, t])
      counts[t] = { restored: upd.rowCount, removed: del.rowCount }
    }
    await client.query(`update dpg_catalog.import_batch set state = 'rolled_back' where id = $1`, [batchId])
    await client.query(`update dpg_catalog.patch set status = 'rolled_back' where applied_batch_id = $1`, [batchId])
    await client.query('commit')
    return { batch_id: String(batchId), state: 'rolled_back', tables: counts }
  } catch (error) { await client.query('rollback').catch(() => {}); throw error }
}
