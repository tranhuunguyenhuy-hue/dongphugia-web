// Project CA (#618) M2.1: the set-based, incremental write path of the catalogue (TEST). Replaces the row-by-row importer for everything after M1.
// A PATCH is a versioned list of {key, payload} rows with a manifest hash. stagePatch stores it; applyPatch resolves the exact keys to canonical ids
// and writes it in a handful of set-based statements inside ONE transaction (atomic batch): duplicate keys are checked, the before-image of every row
// that changes goes to change_log, replaying the same manifest changes nothing, and rollbackBatchSet undoes the latest batch exactly (set-based too).
// No routine lives in the database (the accepted M1 security model has none): this module only sends fixed SQL templates, a few statements per call,
// so it costs a handful of round trips whatever the size (the engineering lane is ~175 ms from TEST). Never prints row content.
import { createHash } from 'node:crypto'

const fail = (code, detail = '') => { throw new Error(detail ? `${code}:${detail}` : code) }
export const LOCK = "select pg_advisory_xact_lock(hashtext('dpg_catalog.import'))" // the importer's lock: one writer at a time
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

const SJ = (section, col, type) => `(r.payload->'${section}'->>'${col}')::${type}` // a field of a nested payload section
const SS = (section, col) => `r.payload->'${section}'->>'${col}'`
const SKU_RESOLVED_LEGACY = `(s.id is not null and exists (select 1 from dpg_catalog.legacy_link l where l.sku_id = s.id and l.legacy_product_id = (r.payload->>'legacy_product_id')::integer and l.match in ('exact', 'adapter_rule')))`
/** One price_version row of a commercial patch row: the legacy snapshot (`legacy`) or the website record (`website`). */
function commercialVersionPart(section, source) {
  return {
    table: 'price_version', pk: ['id'], natural: ['sku_id', 'source', 'observed_at'], hasBatch: true,
    cols: ['legacy_product_id', 'website_status', 'list_price', 'sale_price', 'price', 'voucher_vnd', 'outcome', 'reason', 'applied'],
    rawSql: `select r.seq, s.id as sku_id, '${source}'::text as source, ${SJ(section, 'observed_at', 'timestamptz')} as observed_at, (r.payload->>'legacy_product_id')::integer as legacy_product_id,
      ${SS(section, 'website_status')} as website_status, ${SJ(section, 'list_price', 'numeric')} as list_price, ${SJ(section, 'sale_price', 'numeric')} as sale_price, ${SJ(section, 'price', 'numeric')} as price,
      ${SJ(section, 'voucher_vnd', 'bigint')} as voucher_vnd, ${section === 'legacy' ? "'original'::text" : SS(section, 'outcome')} as outcome, ${SS(section, 'reason')} as reason, ${SJ(section, 'applied', 'boolean')} as applied, ${SKU_RESOLVED_LEGACY} as resolved
      from dpg_catalog.patch_row r ${SKU_JOIN} where r.patch_id = $1 and jsonb_typeof(r.payload->'${section}') = 'object'`,
  }
}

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
    // Legacy reuse is insert-only for an empty content slot. Exact replay stays a no-op, while a changed mapping or
    // source revision cannot silently replace an existing editorial/content row.
    extraReject: `select i.seq, 'LEGACY_CONTENT_EXISTS' as reason from _incoming i
      join dpg_catalog.content t on t.product_id = i.product_id and t.locale = i.locale
      where i.authored_by = 'dpg_legacy' and row(t.title, t.short_description, t.long_description, t.highlights, t.selection_guide,
        t.install_guide, t.seo_title, t.seo_description, t.image_alt, t.status, t.authored_by, t.evidence)
        is distinct from row(i.title, i.short_description, i.long_description, i.highlights, i.selection_guide,
        i.install_guide, i.seo_title, i.seo_description, i.image_alt, i.status, i.authored_by, i.evidence)`,
  },
  relation: {
    table: 'relation', pk: ['id'], natural: ['kind', 'from_sku_id', 'from_product_id', 'to_sku_id', 'to_product_id'],
    conflictTarget: '(kind, (coalesce(from_sku_id,0::bigint)), (coalesce(from_product_id,0::bigint)), (coalesce(to_sku_id,0::bigint)), (coalesce(to_product_id,0::bigint)))',
    hasBatch: true, cols: ['state', 'evidence'],
    // Only DPG-derived configuration navigation between existing public options.
    // The legacy links pin each endpoint to its own original row and route.
    rawSql: `select r.seq, 'configuration_of'::text as kind, s.sku_id as from_sku_id, null::bigint as from_product_id,
      b.sku_id as to_sku_id, null::bigint as to_product_id, 'verified'::text as state, r.payload->'evidence' as evidence,
      (s.product_id<>b.product_id and s.type48=b.type48 and
        r.payload#>>'{evidence,origin}'='dpg-derived' and r.payload#>>'{evidence,source_sha256}' ~ '^[a-f0-9]{64}$'
        and exists (select 1 from dpg_catalog.legacy_link l where l.sku_id=s.sku_id and l.match='exact'
          and l.legacy_product_id::text=r.payload#>>'{evidence,from_legacy_id}' and l.legacy_slug=r.payload#>>'{evidence,from_legacy_slug}')
        and exists (select 1 from dpg_catalog.legacy_link l where l.sku_id=b.sku_id and l.match='exact'
          and l.legacy_product_id::text=r.payload#>>'{evidence,to_legacy_id}' and l.legacy_slug=r.payload#>>'{evidence,to_legacy_slug}')
      ) as resolved from dpg_catalog.patch_row r
      left join dpg_catalog.public_option s
        on s.brand=r.key->>'brand' and s.market=coalesce(r.key->>'market','VN') and s.mfr_code=r.key->>'from_code'
      left join dpg_catalog.public_option b
        on b.brand=s.brand and b.market=s.market and b.mfr_code=r.key->>'to_code'
      where r.patch_id=$1`,
    extraReject: `select i.seq, 'RELATION_EVIDENCE_STALE' as reason from _incoming i
      join dpg_catalog.relation r on r.kind=i.kind and r.from_sku_id=i.from_sku_id and r.to_sku_id=i.to_sku_id
      where (r.state,r.evidence) is distinct from (i.state,i.evidence)`,
  },
  // Media metadata of an exact SKU (key brand, market, mfr_code) or Card (key brand, market, product_key): hero grade, kind, derivative link, hash, size, alpha, aspect and the
  // verified storage reference. A derivative names its master by URL; the master is staged in an EARLIER patch (it is resolved before the batch writes anything).
  media_meta: {
    table: 'media', pk: ['id'], natural: ['product_id', 'sku_id', 'url'], hasBatch: true,
    cols: ['source', 'rights', 'role', 'status', 'selection_reason', 'kind', 'hero_grade', 'derivative_of', 'sha256', 'width', 'height', 'bytes', 'has_alpha', 'aspect', 'storage_ref', 'verified'],
    rawSql: `select r.seq, case when r.key ? 'mfr_code' then s.id end as sku_id, case when r.key ? 'mfr_code' then null::bigint else p.id end as product_id, r.payload->>'url' as url,
      r.payload->>'source' as source, r.payload->>'rights' as rights, coalesce(r.payload->>'role', 'photo') as role, coalesce(r.payload->>'status', 'candidate') as status,
      r.payload->>'selection_reason' as selection_reason, r.payload->>'kind' as kind, r.payload->>'hero_grade' as hero_grade, dm.id as derivative_of, r.payload->>'sha256' as sha256,
      ${J('width', 'integer')} as width, ${J('height', 'integer')} as height, ${J('bytes', 'bigint')} as bytes, ${J('has_alpha', 'boolean')} as has_alpha, r.payload->>'aspect' as aspect,
      r.payload->>'storage_ref' as storage_ref, coalesce(${J('verified', 'boolean')}, false) as verified,
      ((case when r.key ? 'mfr_code' then s.id is not null else p.id is not null end) and r.payload ? 'url' and (r.payload->>'derivative_of_url' is null or dm.id is not null)) as resolved
      from dpg_catalog.patch_row r ${SKU_JOIN} ${PRODUCT_JOIN('p', "not (r.key ? 'mfr_code')")}
      left join dpg_catalog.media dm on r.payload->>'derivative_of_url' is not null and dm.url = r.payload->>'derivative_of_url' and dm.sku_id is not distinct from (case when r.key ? 'mfr_code' then s.id end) and dm.product_id is not distinct from (case when r.key ? 'mfr_code' then null::bigint else p.id end)
      where r.patch_id = $1`,
  },
  // D01 (Owner decision): ONE atomic commercial reconciliation of an exact SKU in one batch. Stored as patch.kind `voucher`: the foundation plan's patch_kind_check lists no other name and widening it
  // needs a destructive step, so this kind supersedes the earlier flat voucher kind (its applied patches stay valid as history). Four parts over the same row: the legacy snapshot (history), the DPG website record
  // (history), the current price (only when it changes) and the voucher judged against the price that is current AFTER the price part. Bounded: it can only touch an exact SKU linked
  // to the named legacy product (legacy_link exact / adapter rule), only with the source `dpg_canonical`, and a price part carries the base it expects (STALE_BASE refuses a moved base).
  voucher: {
    parts: [
      commercialVersionPart('legacy', 'dpg_hita'),
      commercialVersionPart('website', 'dpg_canonical'),
      {
        table: 'price', pk: ['sku_id'], natural: ['sku_id'], hasBatch: false,
        cols: ['source', 'legacy_product_id', 'list_price', 'sale_price', 'price', 'as_of', 'basis', 'status', 'invalidated_reason'],
        rawSql: `select r.seq, s.id as sku_id, ${SS('price', 'source')} as source, (r.payload->>'legacy_product_id')::integer as legacy_product_id, ${SJ('price', 'list_price', 'numeric')} as list_price,
          ${SJ('price', 'sale_price', 'numeric')} as sale_price, ${SJ('price', 'price', 'numeric')} as price, ${SJ('price', 'as_of', 'timestamptz')} as as_of, ${SS('price', 'basis')} as basis,
          coalesce(${SS('price', 'status')}, 'valid') as status, ${SS('price', 'invalidated_reason')} as invalidated_reason,
          jsonb_typeof(r.payload->'expect') = 'object' as expect_present, ${SJ('expect', 'list_price', 'numeric')} as expect_list, ${SJ('expect', 'sale_price', 'numeric')} as expect_sale,
          ${SJ('expect', 'price', 'numeric')} as expect_price, ${SKU_RESOLVED_LEGACY} as resolved
          from dpg_catalog.patch_row r ${SKU_JOIN} where r.patch_id = $1 and jsonb_typeof(r.payload->'price') = 'object'`,
        extraReject: `select i.seq, 'STALE_BASE' as reason from _incoming i left join dpg_catalog.price t on t.sku_id = i.sku_id
          where i.expect_present and (t.sku_id is null or t.list_price is distinct from i.expect_list or t.sale_price is distinct from i.expect_sale or t.price is distinct from i.expect_price)
          union all select i.seq, 'LEGACY_ID_MISMATCH' from _incoming i join dpg_catalog.price t on t.sku_id = i.sku_id where t.legacy_product_id <> i.legacy_product_id`,
      },
      {
        table: 'voucher', pk: ['id'], natural: ['sku_id'], hasBatch: true, hasUpdatedAt: true,
        cols: ['amount_vnd', 'state', 'reason', 'stacking', 'applies_to', 'conditions', 'source', 'legacy_product_id', 'price_status', 'as_of'],
        rawSql: `select r.seq, s.id as sku_id, ${SJ('voucher', 'amount_vnd', 'bigint')} as amount_vnd, ${SS('voucher', 'state')} as state, ${SS('voucher', 'reason')} as reason, 'single_use'::text as stacking,
          'retail_cart'::text as applies_to, ${SS('voucher', 'conditions')} as conditions, 'dpg_legacy'::text as source, (r.payload->>'legacy_product_id')::integer as legacy_product_id,
          ${SS('voucher', 'price_status')} as price_status, ${SJ('voucher', 'as_of', 'timestamptz')} as as_of, ${SKU_RESOLVED_LEGACY} as resolved
          from dpg_catalog.patch_row r ${SKU_JOIN} where r.patch_id = $1 and jsonb_typeof(r.payload->'voucher') = 'object'`,
        extraReject: `select i.seq, 'VOUCHER_NOT_BELOW_PRICE' as reason from _incoming i left join dpg_catalog.price p on p.sku_id = i.sku_id and p.status = 'valid'
          where i.state = 'valid' and (p.sku_id is null or i.amount_vnd >= coalesce(p.price, p.sale_price, p.list_price))`,
      },
    ],
  },
})

// ---------------------------------------------------------------- items (direct write of a new or existing item)
// A catalogue ITEM row creates or updates, by exact keys, the evidence document, the Card (product), the exact option (sku) and its codes in ONE transaction. It is not a staged patch kind (the
// foundation's patch_kind_check lists none and widening it is a destructive step): the rows travel in the package of `m2-ingest`, are written by the same part loop as every patch and share its
// batch, before-images and rollback. Rules: an ABSENT field keeps the current value (a partial row never blanks data); a NEW option is created `held` (never visible: `status` is insert-only, activation
// is a separate decision); a code can only belong to one option (CODE_BELONGS_TO_OTHER_SKU), an option cannot move to another Card (SKU_MOVES_PRODUCT); prices are not item fields (commercial kind only).
const IN_BRAND = `i.item->>'brand'`
const IN_MARKET = `coalesce(i.item->>'market', 'VN')`
const IN_PRODUCT_KEY = `i.item#>>'{product,product_key}'`
export const ITEM_PARTS = Object.freeze([
  {
    table: 'source_document', pk: ['id'], natural: ['url', 'content_sha256'], hasBatch: false, cols: ['brand', 'market', 'kind', 'authority', 'version', 'captured_on'],
    rawSql: `select i.seq, ${IN_BRAND} as brand, ${IN_MARKET} as market, i.item#>>'{source,kind}' as kind, i.item#>>'{source,authority}' as authority, i.item#>>'{source,url}' as url,
      coalesce(i.item#>>'{source,version}', e.version) as version, coalesce((i.item#>>'{source,captured_on}')::date, e.captured_on) as captured_on, i.item#>>'{source,content_sha256}' as content_sha256, true as resolved
      from _in i left join dpg_catalog.source_document e on e.url = i.item#>>'{source,url}' and e.content_sha256 = i.item#>>'{source,content_sha256}'
      where jsonb_typeof(i.item->'source') = 'object'`,
  },
  {
    table: 'product', pk: ['id'], natural: ['brand', 'market', 'product_key'], hasBatch: false, hasUpdatedAt: true, cols: ['official_title', 'display_name', 'type48', 'kind', 'lifecycle', 'source_document_id'],
    rawSql: `select i.seq, ${IN_BRAND} as brand, ${IN_MARKET} as market, ${IN_PRODUCT_KEY} as product_key,
      coalesce(i.item#>>'{product,official_title}', e.official_title) as official_title, coalesce(i.item#>>'{product,display_name}', e.display_name) as display_name,
      coalesce(i.item#>>'{product,type48}', e.type48) as type48, coalesce(i.item#>>'{product,kind}', e.kind, 'item') as kind, coalesce(i.item#>>'{product,lifecycle}', e.lifecycle, 'current') as lifecycle,
      coalesce(sd.id, e.source_document_id) as source_document_id, (coalesce(jsonb_typeof(i.item->'source'), '') <> 'object' or sd.id is not null) as resolved,
      i.item->'product' ? 'expected_type48' as expected_type48_present, i.item#>>'{product,expected_type48}' as expected_type48, e.type48 as current_type48,
      i.item->'product' ? 'expected_kind' as expected_kind_present,
      i.item#>>'{product,expected_kind}' as expected_kind, e.kind as current_kind,
      i.item->'product' ? 'expected_display_name' as expected_display_name_present,
      e.id is not null as product_exists, coalesce(e.display_name, e.official_title) as current_name
      from _in i left join dpg_catalog.product e on e.brand = ${IN_BRAND} and e.market = ${IN_MARKET} and e.product_key = ${IN_PRODUCT_KEY}
      left join dpg_catalog.source_document sd on sd.url = i.item#>>'{source,url}' and sd.content_sha256 = i.item#>>'{source,content_sha256}'`,
    extraReject: `select seq, 'PRODUCT_TYPE_STALE_BASE' as reason from _incoming where expected_type48_present and current_type48 is distinct from expected_type48
      union all select seq, 'PRODUCT_KIND_STALE_BASE' from _incoming where expected_kind_present and current_kind is distinct from expected_kind
      union all select seq, 'PRODUCT_NAME_TARGET_MISSING' from _incoming where expected_display_name_present and not product_exists
      union all select seq, 'PRODUCT_NAME_STALE_BASE' from _incoming where expected_display_name_present and current_name is not null`,
  },
  {
    table: 'sku', pk: ['id'], natural: ['brand', 'market', 'mfr_code'], hasBatch: false, hasUpdatedAt: true, cols: ['product_id', 'option_label', 'is_option', 'dimensions'], insertOnly: ['status'],
    rawSql: `select i.seq, ${IN_BRAND} as brand, ${IN_MARKET} as market, i.item#>>'{sku,mfr_code}' as mfr_code, p.id as product_id,
      coalesce(i.item#>>'{sku,option_label}', e.option_label) as option_label, coalesce((i.item#>>'{sku,is_option}')::boolean, e.is_option, false) as is_option,
      coalesce(i.item#>>'{sku,dimensions}', e.dimensions) as dimensions, 'held'::text as status, p.id is not null as resolved, (e.id is not null and e.product_id is distinct from p.id) as moves_product,
      i.item#>>'{sku,regroup,from_product_key}' as regroup_from, ep.product_key as current_product_key,
      i.item->'sku' ? 'expected_option_label' as label_fill_only, e.id is not null as existing_sku, e.option_label as current_option_label
      from _in i left join dpg_catalog.product p on p.brand = ${IN_BRAND} and p.market = ${IN_MARKET} and p.product_key = ${IN_PRODUCT_KEY}
      left join dpg_catalog.sku e on e.brand = ${IN_BRAND} and e.market = ${IN_MARKET} and e.mfr_code = i.item#>>'{sku,mfr_code}'
      left join dpg_catalog.product ep on ep.id = e.product_id
      where jsonb_typeof(i.item->'sku') = 'object'`,
    // an option stays on its Card unless the row names the Card it leaves (regroup.from_product_key must be its CURRENT Card): the id never changes, the before-image is logged, the old Card is left in place
    extraReject: `select seq, case when regroup_from is null then 'SKU_MOVES_PRODUCT' else 'REGROUP_FROM_MISMATCH' end as reason from _incoming where moves_product and regroup_from is distinct from current_product_key
      union all select seq, 'SKU_LABEL_TARGET_MISSING' from _incoming where label_fill_only and not existing_sku
      union all select seq, 'SKU_LABEL_STALE_BASE' from _incoming where label_fill_only and current_option_label is not null and current_option_label is distinct from option_label`,
  },
  {
    // the exact link of an option to its legacy product row: the old id and slug (old URL -> new identity), kept as data, never routed. 'review' links are not trusted (no price, no activation)
    table: 'legacy_link', pk: ['sku_id', 'legacy_product_id'], natural: ['sku_id', 'legacy_product_id'], hasBatch: false, cols: ['legacy_slug', 'match', 'rule'],
    rawSql: `select i.seq, s.id as sku_id, (l.v->>'legacy_product_id')::integer as legacy_product_id, l.v->>'legacy_slug' as legacy_slug, l.v->>'match' as match, l.v->>'rule' as rule, s.id is not null as resolved
      from _in i cross join lateral jsonb_array_elements(i.item->'legacy') l(v)
      left join dpg_catalog.sku s on s.brand = ${IN_BRAND} and s.market = ${IN_MARKET} and s.mfr_code = i.item#>>'{sku,mfr_code}'
      where jsonb_typeof(i.item->'legacy') = 'array'`,
    extraReject: `select i.seq, 'LEGACY_ROW_LINKED_TO_OTHER_SKU' as reason from _incoming i join dpg_catalog.legacy_link t on t.legacy_product_id = i.legacy_product_id and t.sku_id <> i.sku_id
      where i.match in ('exact', 'adapter_rule') and t.match in ('exact', 'adapter_rule')`,
  },
  {
    // the codes of an option: its own mfr_code is ALWAYS a `primary` row (added when the row does not list it); the others are aliases (page_title, system_code, legacy_dpg) that resolve to this ONE option.
    // An alias moves from another option only when the row names that option (`move_from` = its exact mfr_code); an option's own identity code never moves.
    table: 'code', pk: ['id'], natural: ['brand', 'market', 'code_key'], hasBatch: false, cols: ['sku_id', 'raw_code', 'role'],
    rawSql: `select i.seq, ${IN_BRAND} as brand, ${IN_MARKET} as market, s.id as sku_id, c.raw_code, upper(regexp_replace(c.raw_code, '\\s', '', 'g')) as code_key, coalesce(c.role, 'primary') as role, c.move_from, s.id is not null as resolved
      from _in i cross join lateral (
        select e.v->>'raw_code' as raw_code, e.v->>'role' as role, e.v->>'move_from' as move_from from jsonb_array_elements(coalesce(i.item->'codes', '[]'::jsonb)) e(v)
        union all
        select i.item#>>'{sku,mfr_code}', 'primary', null where not exists (select 1 from jsonb_array_elements(coalesce(i.item->'codes', '[]'::jsonb)) x(v)
          where upper(regexp_replace(x.v->>'raw_code', '\\s', '', 'g')) = upper(regexp_replace(i.item#>>'{sku,mfr_code}', '\\s', '', 'g')))) c
      left join dpg_catalog.sku s on s.brand = ${IN_BRAND} and s.market = ${IN_MARKET} and s.mfr_code = i.item#>>'{sku,mfr_code}'
      where jsonb_typeof(i.item->'sku') = 'object'`,
    extraReject: `select i.seq, 'CODE_BELONGS_TO_OTHER_SKU' as reason from _incoming i join dpg_catalog.code t on t.brand = i.brand and t.market = i.market and t.code_key = i.code_key
        where t.sku_id <> i.sku_id and (i.move_from is null or not exists (select 1 from dpg_catalog.sku o where o.id = t.sku_id and o.mfr_code = i.move_from))
      union all select i.seq, 'CODE_IS_OWNER_IDENTITY' from _incoming i join dpg_catalog.code t on t.brand = i.brand and t.market = i.market and t.code_key = i.code_key join dpg_catalog.sku o on o.id = t.sku_id
        where t.sku_id <> i.sku_id and i.move_from is not null and upper(regexp_replace(o.mfr_code, '\\s', '', 'g')) = i.code_key`,
  },
])

/** Writes the item rows of a package inside the CALLER's open transaction (parts in order, one shared batch). Returns the part loop result: { reasons, stats, changedTotal, ... }. */
export async function ingestItems(client, items, batchRef) {
  await client.query(LOCK)
  await client.query('drop table if exists _in')
  await client.query('create temp table _in (seq integer, item jsonb) on commit drop')
  await client.query(`insert into _in select (ordinality - 1)::int, value from jsonb_array_elements($1::jsonb) with ordinality`, [JSON.stringify(items)])
  try { return await runParts(client, { parts: ITEM_PARTS, rawFor: (spec) => spec.rawSql, batchRef }) } finally { await client.query('drop table if exists _in').catch(() => {}) }
}

/** The package's ONE batch, created lazily at the first real change (a no-op package leaves no batch). */
async function ensureBatch(client, batchRef) {
  if (!batchRef.id) batchRef.id = (await client.query(`insert into dpg_catalog.import_batch (label, input_sha256) values ($1, $2) returning id::text as id`, [batchRef.label.slice(0, 200), batchRef.inputSha])).rows[0].id
  return batchRef.id
}

const tableOf = (spec) => `dpg_catalog.${ident(spec.table)}`
const eqNatural = (spec, a, b) => spec.natural.map((c) => `${a}.${c} is not distinct from ${b}.${c}`).join(' and ')
const colList = (spec) => spec.cols.join(', ')
const rowOf = (alias, cols) => `(${cols.map((c) => `${alias}.${c}`).join(', ')})`

/** The conflict clause: attribute_value has two partial unique indexes (SKU scope and Card scope), so it is applied in two statements by target kind. */
function upsertSqls(spec) {
  const t = tableOf(spec)
  const targets = spec.table === 'attribute_value'
    ? [{ where: 'i.sku_id is not null', conflict: '(sku_id, attribute_key, source) where sku_id is not null' }, { where: 'i.product_id is not null', conflict: '(product_id, attribute_key, source) where product_id is not null' }]
    : [{ where: 'true', conflict: spec.conflictTarget ?? `(${spec.natural.join(', ')})` }]
  const insertCols = [...spec.natural.filter((c) => !spec.cols.includes(c)), ...spec.cols, ...(spec.insertOnly ?? [])] // insertOnly: set when the row is created, never changed by a later write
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
/** `inTx`: the caller owns the transaction (the dry-run of a whole package): nothing is committed or rolled back here. */
export async function stagePatch(client, { kind, producer, label, version, rows }, { inTx = false } = {}) {
  if (!Object.hasOwn(KINDS, kind)) fail('PATCH_KIND_NOT_SUPPORTED', kind)
  if (!PRODUCERS.includes(producer)) fail('PATCH_PRODUCER_INVALID')
  if (!Array.isArray(rows) || !rows.length || rows.length > 100000) fail('PATCH_ROWS_INVALID')
  if (!rows.every((r) => r && typeof r === 'object' && r.key && typeof r.key === 'object' && !Array.isArray(r.key) && r.payload && typeof r.payload === 'object' && !Array.isArray(r.payload))) fail('PATCH_ROW_SHAPE_INVALID')
  const manifest = manifestSha256(kind, version, rows)
  const found = (await client.query('select id::int as id, status from dpg_catalog.patch where manifest_sha256 = $1', [manifest])).rows[0]
  if (found) {
    const reopen = found.status === 'rolled_back' || found.status === 'rejected' // a refused patch is judged again when the catalogue it was refused against has changed
    if (reopen) await client.query(`update dpg_catalog.patch set status = 'staged', applied_batch_id = null, applied_at = null, result = null where id = $1`, [found.id])
    return { id: found.id, manifest_sha256: manifest, existing: true, status: reopen ? 'staged' : found.status }
  }
  if (!inTx) await client.query('begin')
  try {
    await client.query(LOCK)
    const id = (await client.query(`insert into dpg_catalog.patch (kind, producer, manifest_sha256, version, label, row_count) values ($1,$2,$3,$4,$5,$6) returning id::int as id`, [kind, producer, manifest, version, label, rows.length])).rows[0].id
    for (let offset = 0; offset < rows.length; offset += CHUNK_ROWS) {
      await client.query(`insert into dpg_catalog.patch_row (patch_id, seq, key, payload) select $1, $2::int + t.ord::int - 1, t.e->'key', t.e->'payload' from jsonb_array_elements($3::jsonb) with ordinality as t(e, ord)`,
        [id, offset, JSON.stringify(rows.slice(offset, offset + CHUNK_ROWS))])
    }
    if (!inTx) await client.query('commit')
    return { id, manifest_sha256: manifest, existing: false, status: 'staged' }
  } catch (error) { if (!inTx) await client.query('rollback').catch(() => {}); throw error }
}

async function reject(client, patchId, reasons) {
  await client.query(`update dpg_catalog.patch set status = 'rejected', result = $2::jsonb where id = $1`, [patchId, JSON.stringify({ rejected: reasons.slice(0, 50), total: reasons.length })])
}

/**
 * The shared part loop of every multi-table write: each part is resolved, checked and written in order inside the CALLER's open transaction, so a later part is judged against the state the earlier
 * parts left. `rawFor(spec)` yields the part's row source (the staged patch rows, or the rows of a direct item write). Nothing is committed here.
 */
async function runParts(client, { parts, rawFor, batchRef }) {
  const reasons = [], stats = []
  let inserted = 0, updated = 0, changedTotal = 0
  await client.query('drop table if exists _raw, _incoming')
  for (const spec of parts) {
    await client.query(`create temp table _raw on commit drop as ${rawFor(spec)}`) // utility statement: ids are inlined, never bound
    const unresolved = (await client.query('select seq from _raw where not coalesce(resolved, false) order by seq limit 50')).rows
    for (const r of unresolved) reasons.push({ seq: r.seq, reason: 'KEY_NOT_RESOLVED', ...(parts.length > 1 ? { part: spec.table } : {}) })
    if (!reasons.length) {
      const nk = spec.natural.join(', ')
      const payloadRow = `row(${spec.cols.join(', ')})`
      const dup = (await client.query(`select min(seq) as seq from _raw group by ${nk} having count(*) > 1 and count(distinct ${payloadRow}::text) > 1 limit 50`)).rows
      for (const r of dup) reasons.push({ seq: r.seq, reason: 'DUPLICATE_KEY_WITH_DIFFERENT_PAYLOAD', ...(parts.length > 1 ? { part: spec.table } : {}) })
    }
    if (!reasons.length) {
      await client.query(`create temp table _incoming on commit drop as select distinct on (${spec.natural.join(', ')}) * from _raw order by ${spec.natural.join(', ')}, seq desc`)
      if (spec.extraReject) for (const r of (await client.query(spec.extraReject)).rows) reasons.push({ seq: r.seq, reason: r.reason, ...(parts.length > 1 ? { part: spec.table } : {}) })
    }
    if (reasons.length) break
    const changed = (await client.query(`select count(*)::int as n from _incoming i left join ${tableOf(spec)} t on ${eqNatural(spec, 't', 'i')} where t.${spec.pk[0]} is null or ${rowOf('t', spec.cols)} is distinct from ${rowOf('i', spec.cols)}`)).rows[0].n
    if (changed) {
      await ensureBatch(client, batchRef)
      let partInserted = 0, partUpdated = 0
      for (const sql of upsertSqls(spec)) { const r = (await client.query(sql, [batchRef.id])).rows[0]; partInserted += r.inserted; partUpdated += r.updated }
      inserted += partInserted; updated += partUpdated; changedTotal += changed
      stats.push({ table: spec.table, inserted: partInserted, updated: partUpdated })
    }
    await client.query('drop table if exists _raw, _incoming')
  }
  return { reasons, batch: batchRef.id, inserted, updated, changedTotal, stats }
}

// ---------------------------------------------------------------- readiness and status (held -> active by objective rules, never by sweep)
// The blockers of an option, by the same rules as the public views (D07: exact identity, name, type, a valid main image, evidence source, quote or price eligibility; NOT every optional filter, content or gallery).
// Optional specifications, dimensions and the essentials check are completeness signals, never a per-item blocker (Foundation R3, plan test-ca-m2-d07-readiness: sku_readiness.data_ready says the same).
// `status` itself is not a blocker here: the list says what stands between an option and `active`. A deliverable image = the public_option rule: a verified object of the isolated zone (selected) or a live DPG CDN image.
const BUNNY_OK = `coalesce(m.storage_ref like 'bunny:dpg-media-staging:%' and m.verified, false)`
export const READINESS_SQL = `
  select r.sku_id::text as sku_id, array_remove(array[
    case when r.lifecycle <> 'current' then 'LIFECYCLE_NOT_CURRENT' end,
    case when r.kind not in ('item', 'set') and not (r.kind = 'part' and r.type48 like 'T10.%') then 'KIND_NOT_LISTABLE' end,
    case when not r.type_ok then 'TYPE48_MISSING' end,
    case when not r.name_ok then 'NAME_MISSING' end,
    case when not r.media_any then 'NO_MEDIA' end,
    case when not exists (select 1 from dpg_catalog.media m where (m.sku_id = r.sku_id or (m.product_id = r.product_id and m.sku_id is null)) and m.status in ('selected', 'candidate')
        and m.role in ('photo', 'option') and coalesce(m.kind, 'photo') in ('photo', 'detail', 'listing_derivative')
        and (r.kind <> 'part' or m.sku_id = r.sku_id)
        and ((${BUNNY_OK} and m.status = 'selected') or (not ${BUNNY_OK} and m.url like 'https://dpg-products.b-cdn.net/%'))) then 'NO_DELIVERABLE_IMAGE' end,
    case when p.source_document_id is null then 'NO_EVIDENCE_SOURCE' end,
    case when exists (select 1 from dpg_catalog.attribute_value v where (v.sku_id = r.sku_id or v.product_id = r.product_id) and v.state = 'conflict') then 'ATTRIBUTE_CONFLICT' end,
    case when r.kind = 'part' and r.type48 like 'T10.%'
          and not exists (select 1 from dpg_catalog.legacy_link l where l.sku_id = r.sku_id and l.match in ('exact', 'adapter_rule')) then 'LEGACY_LINK_MISSING' end,
    case when exists (select 1 from dpg_catalog.legacy_link l where l.sku_id = r.sku_id and l.match = 'review')
          and not exists (select 1 from dpg_catalog.legacy_link l where l.sku_id = r.sku_id and l.match in ('exact', 'adapter_rule')) then 'LEGACY_LINK_UNRESOLVED' end,
    case when r.kind = 'part' and r.type48 like 'T10.%' and (
          exists (select 1 from dpg_catalog.code_conflict cc where cc.brand = r.brand and cc.market = r.market and cc.state = 'open'
            and cc.code_key = upper(regexp_replace(r.mfr_code, '[[:space:]]', '', 'g')))
          or exists (select 1 from dpg_catalog.code c join dpg_catalog.code_conflict cc
            on cc.brand = c.brand and cc.market = c.market and cc.code_key = c.code_key and cc.state = 'open'
            where c.sku_id = r.sku_id)) then 'CODE_CONFLICT' end
  ], null) as blockers
  from dpg_catalog.sku_readiness r join dpg_catalog.product p on p.id = r.product_id where r.sku_id = any($1::bigint[])`

export const STATUS_TARGETS = Object.freeze(['active', 'held', 'archived'])

/**
 * The status stage of a package, inside the CALLER's open transaction: each entry names ONE exact option and the status it moves to.
 *  - `held` and `archived` are always allowed (reversible: the before-image is in change_log; an archived option comes back through `held`).
 *  - `active` is allowed only from `held` and only when EVERY objective blocker is clear AFTER the package's own writes (items, values, media, prices), judged by READINESS_SQL and re-checked against the real
 *    public_option view. A single blocker rejects the whole package (nothing is kept). Nothing here sweeps: only the options named are touched, and an ingest without a status stage never activates anything.
 */
export async function applyStatusChanges(client, changes, batchRef) {
  await client.query(LOCK)
  const reasons = []
  const rows = (await client.query(`
    with t as (select (ordinality - 1)::int as seq, value->>'brand' as brand, coalesce(value->>'market', 'VN') as market, value->>'mfr_code' as mfr_code, value->>'to' as to_status from jsonb_array_elements($1::jsonb) with ordinality)
    select t.seq, t.to_status, s.id::text as sku_id, s.status as cur from t left join dpg_catalog.sku s on s.brand = t.brand and s.market = t.market and s.mfr_code = t.mfr_code order by t.seq`, [JSON.stringify(changes)])).rows
  const wanted = new Map()
  for (const r of rows) {
    if (!r.sku_id) { reasons.push({ seq: r.seq, reason: 'KEY_NOT_RESOLVED', part: 'status' }); continue }
    const prior = wanted.get(r.sku_id)
    if (prior && prior.to_status !== r.to_status) { reasons.push({ seq: r.seq, reason: 'DUPLICATE_KEY_WITH_DIFFERENT_PAYLOAD', part: 'status' }); continue }
    if (r.to_status === 'active' && !['held', 'active'].includes(r.cur)) { reasons.push({ seq: r.seq, reason: 'STATUS_TRANSITION_NOT_ALLOWED', part: 'status', from: r.cur, to: r.to_status }); continue }
    wanted.set(r.sku_id, r)
  }
  if (reasons.length) return { reasons, changed: 0, activated: 0, held: 0, archived: 0 }
  const moving = [...wanted.values()].filter((r) => r.cur !== r.to_status)
  const count = (to) => moving.filter((r) => r.to_status === to).length
  if (!moving.length) return { reasons, changed: 0, activated: 0, held: 0, archived: 0 }
  await ensureBatch(client, batchRef)
  const ids = moving.map((r) => r.sku_id), to = moving.map((r) => r.to_status)
  await client.query(`
    with log as (insert into dpg_catalog.change_log (batch_id, table_name, row_pk, op, before)
      select $1, 'sku', jsonb_build_object('id', s.id), 'update', to_jsonb(s) from dpg_catalog.sku s join unnest($2::bigint[]) u(id) on u.id = s.id returning 1)
    update dpg_catalog.sku s set status = u.to_status, updated_at = now() from unnest($2::bigint[], $3::text[]) u(id, to_status) where s.id = u.id`, [batchRef.id, ids, to])
  const activating = moving.filter((r) => r.to_status === 'active')
  if (activating.length) {
    const ready = new Map((await client.query(READINESS_SQL, [activating.map((r) => r.sku_id)])).rows.map((r) => [r.sku_id, r.blockers]))
    for (const r of activating) for (const b of ready.get(r.sku_id) ?? ['NO_SUCH_OPTION']) reasons.push({ seq: r.seq, reason: `NOT_READY:${b}`, part: 'status' })
    if (!reasons.length) { // the real public view is the last judge: the option must be listable with a deliverable image
      const listed = new Set((await client.query(`select sku_id::text as id from dpg_catalog.public_option where sku_id = any($1::bigint[]) and image_state <> 'missing'`, [activating.map((r) => r.sku_id)])).rows.map((r) => r.id))
      for (const r of activating) if (!listed.has(r.sku_id)) reasons.push({ seq: r.seq, reason: 'NOT_LISTABLE_AFTER_ACTIVATION', part: 'status' })
    }
  }
  return { reasons, changed: moving.length, activated: count('active'), held: count('held'), archived: count('archived') }
}

const SAVEPOINT = 'ca_patch'

/** Apply a staged patch as ONE atomic batch. Returns { status: 'applied'|'rejected', ... }; infrastructure errors throw and leave nothing behind.
 *  A kind has one target table, or several `parts` over the same patch rows (the commercial kind): each part is resolved, checked and written in order inside the SAME transaction
 *  and batch, so a later part is judged against the state the earlier parts left (a voucher against the price that is current after the price part); one refusal rejects the whole patch.
 *  `dryRun`: the same checks and writes run, then nothing is kept (status 'validated', or 'rejected' without recording the refusal). `inTx`: the caller owns the transaction (a savepoint isolates this patch),
 *  so a whole package can be dry-run with later patches seeing the effects of earlier ones. */
export async function applyPatch(client, patchId, { dryRun = false, inTx = false, batchRef = null } = {}) {
  const keep = dryRun || inTx // nothing here may persist a refusal or commit
  if (inTx) await client.query(`savepoint ${SAVEPOINT}`); else await client.query('begin')
  const finish = async (commit) => { if (inTx) await client.query(commit ? `release savepoint ${SAVEPOINT}` : `rollback to savepoint ${SAVEPOINT}`); else await client.query(commit ? 'commit' : 'rollback') }
  try {
    await client.query(LOCK)
    const p = (await client.query('select id::int as id, kind, manifest_sha256, label, status from dpg_catalog.patch where id = $1 for update', [patchId])).rows[0]
    if (!p) fail('PATCH_NOT_FOUND')
    if (p.status === 'applied') { await finish(true); return { status: 'applied', noop: true, patch_id: p.id } }
    if (p.status !== 'staged') fail('PATCH_NOT_STAGED', p.status)
    const kind = KINDS[p.kind]
    if (!kind) fail('PATCH_KIND_NOT_SUPPORTED', p.kind)
    if (!Number.isInteger(p.id)) fail('PATCH_ID_INVALID')
    const res = await runParts(client, { parts: kind.parts ?? [kind], rawFor: (spec) => spec.rawSql.replaceAll('$1', String(p.id)), batchRef: batchRef ?? { id: null, label: `m2:${p.kind}:${p.label}`, inputSha: p.manifest_sha256 } })
    if (res.reasons.length) {
      await finish(false)
      if (!keep) { await client.query('begin'); await reject(client, p.id, res.reasons); await client.query('commit') }
      return { status: 'rejected', ...(dryRun ? { dry_run: true } : {}), patch_id: p.id, rejected: res.reasons.slice(0, 50), total: res.reasons.length }
    }
    if (dryRun) { await finish(false); return { status: 'validated', dry_run: true, patch_id: p.id, ...(res.changedTotal ? { inserted: res.inserted, updated: res.updated, rows: res.changedTotal, parts: res.stats } : { noop: true }) } }
    if (!res.changedTotal) {
      await client.query(`update dpg_catalog.patch set status = 'applied', applied_at = now(), result = $2::jsonb where id = $1`, [p.id, JSON.stringify({ noop: true, rows: 0 })])
      await finish(true)
      return { status: 'applied', noop: true, patch_id: p.id }
    }
    const result = { inserted: res.inserted, updated: res.updated, rows: res.changedTotal, parts: res.stats }
    await client.query(`update dpg_catalog.patch set status = 'applied', applied_batch_id = $2, applied_at = now(), result = $3::jsonb where id = $1`, [p.id, res.batch, JSON.stringify(result)])
    await finish(true)
    return { status: 'applied', patch_id: p.id, batch_id: res.batch, ...result }
  } catch (error) {
    if (inTx) await client.query(`rollback to savepoint ${SAVEPOINT}`).catch(() => {}); else await client.query('rollback').catch(() => {})
    // a database constraint (check, foreign key) refused a row: the batch is gone with the transaction; the patch is marked rejected with the constraint name only
    if (/^23/.test(error.code ?? '')) {
      const reason = { reason: 'CONSTRAINT_VIOLATION', code: error.code, constraint: error.constraint ?? null, table: error.table ?? null }
      if (!keep) { await client.query('begin'); await reject(client, patchId, [reason]); await client.query('commit') }
      return { status: 'rejected', ...(dryRun ? { dry_run: true } : {}), patch_id: patchId, rejected: [reason], total: 1 }
    }
    throw error
  }
}

// Foreign-key safe undo order for the tables the engine writes (children first).
const UNDO_ORDER = ['voucher', 'price_version', 'price', 'relation', 'legacy_link', 'media', 'content', 'attribute_value', 'attribute_applicability', 'attribute_def', 'code', 'sku', 'product', 'source_document']
const specOfTable = (t) => [...Object.values(KINDS).flatMap((k) => k.parts ?? [k]), ...ITEM_PARTS].find((x) => x.table === t)

/** Undo ONE applied batch, set-based. Only the latest applied batch may be undone (same rule as the M1 importer). */
export async function rollbackBatchSet(client, batchId) {
  await client.query('begin')
  try {
    await client.query(LOCK)
    const latest = (await client.query(`select max(id)::text as id from dpg_catalog.import_batch where state = 'applied'`)).rows[0].id
    if (String(batchId) !== latest) fail('NOT_LATEST_BATCH', `latest=${latest}`)
    const label = (await client.query('select label from dpg_catalog.import_batch where id = $1', [batchId])).rows[0]?.label ?? ''
    if (!label.startsWith('m2:')) fail('BATCH_NOT_WRITTEN_BY_THE_PATCH_ENGINE') // the M1 importer rolls its own batches back
    const tables = (await client.query('select distinct table_name from dpg_catalog.change_log where batch_id = $1', [batchId])).rows.map((r) => r.table_name)
    const unknown = tables.filter((t) => !UNDO_ORDER.includes(t))
    if (unknown.length) fail('BATCH_TOUCHES_TABLES_OUTSIDE_THE_PATCH_ENGINE', unknown.join(','))
    const counts = {}
    for (const t of UNDO_ORDER.filter((x) => tables.includes(x))) {
      const spec = specOfTable(t)
      const cols = (await client.query(`select column_name as c from information_schema.columns where table_schema = 'dpg_catalog' and table_name = $1 and is_generated = 'NEVER' order by ordinal_position`, [ident(t)])).rows.map((r) => ident(r.c))
      const setCols = cols.filter((c) => !spec.pk.includes(c))
      const pkEq = spec.pk.map((c) => `x.${c} = r.${c}`).join(' and ')
      const upd = !setCols.length ? { rowCount: 0 } : await client.query(`update dpg_catalog.${t} x set ${setCols.map((c) => `${c} = r.${c}`).join(', ')}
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
