// Read-only SQL text generators for the TEST snapshot export (#670). Print only; the queries are executed through the existing read-only access.
export const SHIP_TABLES = [
  // load order = foreign-key order (parents first); every table below is read in full from the pinned TEST project
  { name: 'brand', pk: ['code'] }, { name: 'import_batch', pk: ['id'] }, { name: 'source_document', pk: ['id'] }, { name: 'attribute_def', pk: ['key'] },
  { name: 'attribute_applicability', pk: ['type48', 'attribute_key'] }, { name: 'product', pk: ['id'] }, { name: 'sku', pk: ['id'] },
  { name: 'code', pk: ['id'] }, { name: 'code_conflict', pk: ['brand', 'market', 'code_key'] }, { name: 'price', pk: ['sku_id'] },
  { name: 'price_version', pk: ['id'] }, { name: 'voucher', pk: ['id'] }, { name: 'relation', pk: ['id'] }, { name: 'legacy_link', pk: ['sku_id', 'legacy_product_id'] },
  { name: 'exception', pk: ['id'] }, { name: 'eligibility_exception', pk: ['id'] }, { name: 'series', pk: ['id'] }, { name: 'product_series', pk: ['product_id', 'series_id'] },
  { name: 'media', pk: ['id'] }, { name: 'attribute_value', pk: ['id'] }, { name: 'content', pk: ['id'] }, { name: 'legacy_content_public', pk: ['product_id'] },
  { name: 'legacy_document', pk: ['legacy_document_id'] }, { name: 'legacy_url_inventory', pk: ['path'] },
]
// Schema-only in Production (audit/staging data of the import tooling stays in TEST): change_log, patch, patch_row, import_stage, legacy_export_stage.
export const SCHEMA_ONLY_TABLES = ['change_log', 'patch', 'patch_row', 'import_stage', 'legacy_export_stage']

const ident = (s) => { if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new Error(`IDENT:${s}`); return s }
// Text primary keys are ordered and compared with the C collation everywhere (TEST, local rehearsal, Production), so checksums do not depend on database locale.
const TEXT_PK = new Set(['code', 'key', 'type48', 'attribute_key', 'brand', 'market', 'code_key', 'path'])
const ocol = (c, a = '') => `${a}${ident(c)}${TEXT_PK.has(c) ? ' collate "C"' : ''}`
export const orderBy = (t, a = '') => t.pk.map((c) => ocol(c, a)).join(', ')
const pkJson = (t, a = '') => `jsonb_build_array(${t.pk.map((c) => `${a}${ident(c)}`).join(', ')})`

/** One row per planned chunk (table, chunk number, rows, bytes, first and last primary key), chunks of about `target` bytes of row JSON. Numeric primary keys only. */
export function boundariesSql(target = 2_000_000, names = SHIP_TABLES.map((t) => t.name)) {
  return SHIP_TABLES.filter((t) => names.includes(t.name)).map((t) => `select '${t.name}' as tbl, b as chunk, count(*)::int as n, sum(len)::bigint as bytes, (array_agg(pk order by ord))[1] as first_pk, (array_agg(pk order by ord desc))[1] as last_pk
from (select pk, len, ord, floor((sum(len) over (order by ord) - len) / ${target})::int as b
  from (select ${pkJson(t)} as pk, length(to_jsonb(x)::text) as len, row_number() over (order by ${orderBy(t)}) as ord from dpg_catalog.${ident(t.name)} x) q) r group by b`).join('\nunion all\n') + '\norder by 1, 2'
}

const lit = (v) => (typeof v === 'number' ? String(v) : `'${String(v).replaceAll("'", "''")}'`)
/** Predicate selecting the primary-key range [first, last] of a chunk (row comparison; numeric keys only). */
export function rangePredicate(t, first, last) {
  const cols = `(${t.pk.map(ident).join(', ')})`
  return `${cols} >= (${first.map(lit).join(', ')}) and ${cols} <= (${last.map(lit).join(', ')})`
}

/** Export of one or more chunks: every item is { table, first, last } (first/last null = whole table). One result row per item with the stripped row texts
 *  (top-level nulls removed, jsonb texts), the count, the first/last key, and the md5 of the FULL row texts in primary-key order (what the Production postcheck recomputes). */
export function exportSql(items) {
  const sel = items.map(({ table, first = null, last = null }, i) => {
    const t = SHIP_TABLES.find((x) => x.name === table)
    if (!t) throw new Error(`TABLE_UNKNOWN:${table}`)
    return `select ${i} as item, '${t.name}' as tbl, to_jsonb(x) as j, jsonb_build_array(${t.pk.map((c) => `x.${ident(c)}`).join(', ')}) as pk, row_number() over (order by ${orderBy(t, 'x.')}) as ord from dpg_catalog.${ident(t.name)} x${first == null ? '' : ` where ${rangePredicate(t, first, last).replaceAll(/\((\w[\w, ]*)\)/g, (m) => m)}`}`
  })
  return `with s as (\n${sel.join('\nunion all\n')})
select jsonb_build_object('item', item, 'tbl', tbl, 'n', count(*), 'first', (array_agg(pk order by ord))[1], 'last', (array_agg(pk order by ord desc))[1],
  'md5', md5(coalesce(string_agg(j::text, E'\\n' order by ord), '')),
  'rows', coalesce(jsonb_agg((select jsonb_object_agg(k, v) from jsonb_each(j) e(k, v) where v <> 'null'::jsonb)::text order by ord), '[]'::jsonb)) as r
from s group by item, tbl order by item`
}

/** Whole-table fingerprints (count + md5 of the full row texts): taken at export time and again at the end to detect TEST drift during the export. */
export function tableDigestSql() {
  return SHIP_TABLES.map((t) => `select '${t.name}' as tbl, count(*)::int as n, md5(coalesce(string_agg(to_jsonb(x)::text, E'\\n' order by ${orderBy(t, 'x.')}), '')) as md5 from dpg_catalog.${ident(t.name)} x`).join('\nunion all\n') + '\norder by 1'
}
