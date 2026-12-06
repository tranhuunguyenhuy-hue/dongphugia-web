import { GROUPS, TYPES } from '../../../../supabase/functions/_shared/catalogue/taxonomy-48.mjs'
import { acquirePublicReadSlot, publicReadScope, withPublicReadScope } from './public-read-scope'
import { createPublicPgClient } from './public-db'
import { PRIVATE_CACHE_CONTROL } from '../worker-policy'

const READER = 'dpg_catalog_ro'
const LOGIN = 'dpg_public_m3_test'
const RUNTIME_ROLE = 'dpg_catalog_runtime_test'
const PUBLIC_VIEWS = ['public_card', 'public_option', 'public_code_lookup']
const IMAGE_HOSTS = new Set(['dpg-products.b-cdn.net', 'dpg-media-staging.b-cdn.net'])
type TestPublicBinding = { connectionString?: unknown }

const loginProof = `
  SELECT NOT (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls)
    AND rolcanlogin AND session_user = $1 AND current_user = session_user
    AND current_setting('transaction_read_only') = 'on'
    AND pg_has_role(current_user, 'dpg_catalog_runtime_test', 'SET')
    AND NOT pg_has_role(current_user, 'dpg_catalog_runtime_test', 'USAGE')
    AND NOT pg_has_role(current_user, 'dpg_catalog_rw', 'MEMBER')
    AND EXISTS (
      SELECT 1 FROM pg_auth_members m
      JOIN pg_roles granted ON granted.oid = m.roleid
      WHERE m.member = (SELECT oid FROM pg_roles WHERE rolname = current_user)
        AND granted.rolname = $2 AND m.set_option AND NOT m.inherit_option AND NOT m.admin_option
    )
    AND NOT EXISTS (
      SELECT 1 FROM pg_auth_members m
      JOIN pg_roles granted ON granted.oid = m.roleid
      WHERE m.member = (SELECT oid FROM pg_roles WHERE rolname = current_user)
        AND granted.rolname LIKE 'dpg_catalog_%' AND granted.rolname <> $2
    )
    AND NOT EXISTS (
      SELECT 1 FROM pg_namespace n WHERE n.nspname IN ('dpg_catalog', 'dpg_app', 'dpg_commerce')
        AND has_schema_privilege(n.oid, 'CREATE')
    )
    AND NOT EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname IN ('dpg_catalog', 'dpg_app', 'dpg_commerce') AND (
        (c.relkind IN ('r','v','m','p','f') AND (
          has_table_privilege(c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
          OR has_any_column_privilege(c.oid, 'INSERT,UPDATE,REFERENCES')
        )) OR (c.relkind = 'S' AND has_sequence_privilege(c.oid, 'USAGE,SELECT,UPDATE'))
      )
    ) AS approved
  FROM pg_roles WHERE rolname = current_user
`

const runtimeRoleProof = `
  SELECT current_user = $1 AND NOT (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls)
    AND NOT rolcanlogin AND pg_has_role(current_user, 'dpg_catalog_ro', 'SET')
    AND NOT pg_has_role(current_user, 'dpg_catalog_ro', 'USAGE')
    AND NOT pg_has_role(current_user, 'dpg_catalog_rw', 'MEMBER')
    AND EXISTS (
      SELECT 1 FROM pg_auth_members m
      JOIN pg_roles granted ON granted.oid = m.roleid
      WHERE m.member = (SELECT oid FROM pg_roles WHERE rolname = current_user)
        AND granted.rolname = $2 AND m.set_option AND NOT m.inherit_option AND NOT m.admin_option
    )
    AND NOT EXISTS (
      SELECT 1 FROM pg_auth_members m
      JOIN pg_roles granted ON granted.oid = m.roleid
      WHERE m.member = (SELECT oid FROM pg_roles WHERE rolname = current_user)
        AND granted.rolname LIKE 'dpg_catalog_%' AND granted.rolname <> $2
    ) AS approved
  FROM pg_roles WHERE rolname = current_user
`

// Verify effective grants on both identities, including column-level grants and extra views.
const grantProof = `
  SELECT current_user = $1 AND current_setting('transaction_read_only') = 'on'
    AND NOT EXISTS (
      SELECT 1 FROM pg_namespace n WHERE n.nspname IN ('dpg_catalog', 'dpg_app', 'dpg_commerce')
        AND has_schema_privilege(n.oid, 'CREATE')
    )
    AND NOT EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname IN ('dpg_catalog', 'dpg_app', 'dpg_commerce') AND (
        (c.relkind IN ('r','v','m','p','f') AND (
          has_table_privilege(c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
          OR has_any_column_privilege(c.oid, 'INSERT,UPDATE,REFERENCES')
          OR (has_any_column_privilege(c.oid, 'SELECT')
            AND NOT (n.nspname = 'dpg_catalog' AND c.relkind = 'v' AND c.relname = ANY($2::text[])))
        )) OR (c.relkind = 'S' AND has_sequence_privilege(c.oid, 'USAGE,SELECT,UPDATE'))
      )
    )
    AND NOT EXISTS (
      SELECT 1 FROM unnest($2::text[]) AS allowed(view_name)
      WHERE NOT coalesce(has_table_privilege(to_regclass('dpg_catalog.' || view_name), 'SELECT'), false)
    ) AS approved
`

type Browse = { type: string; brand: string | null; eligibility: string | null; minPrice: number | null; maxPrice: number | null; offset: number; facets?: Record<string, string[]>; includeFacets?: true }
type Exact = { code: string; brand: string | null; detail?: true }
const typeIds = new Set((TYPES as readonly { id: string }[]).map(({ id }) => id))
const PAGE_SIZE = 24
const groupTypes = new Map((GROUPS as readonly [string, string, [string, string][]][]).map(([id, , types]) => [id, types.map(([code]) => code)]))
type Taxonomy = { taxonomy: true; brand: string | null }
type Selection = Browse | Exact | Taxonomy
type Facet = { attribute_key: string; label_vi: string; value_type: string; unit: string | null; values: { value: string; label: string }[] }
type Row = {
  selected?: boolean; total_cards?: number; sku_id: string; product_id: string; brand: string; market: string; mfr_code: string; name: string;
  product_key: string; type48: string; option_label: string | null; price: string | number | null;
  list_price: string | number | null; sale_price: string | number | null; price_basis: string | null;
  can_buy: boolean; can_quote: boolean; can_index: boolean; image_url: string | null; image_state: string;
}

const optionColumns = `o.sku_id, o.product_id, o.brand, o.market, o.mfr_code, o.name, o.product_key, o.type48,
  o.option_label, o.price, o.list_price, o.sale_price, o.price_basis, o.can_buy, o.can_quote,
  o.can_index, o.image_url, o.image_state`

// The existing TEST Hyperdrive login also serves established Public reads. This endpoint starts a read-only
// transaction and switches through the NOLOGIN runtime role to the three-view role before any catalogue SELECT.
async function read(selection: Selection, binding: TestPublicBinding) {
  if (typeof binding.connectionString !== 'string' || !binding.connectionString) {
    throw new Error('CA_TEST_DATABASE_BINDING_REQUIRED')
  }
  const release = await acquirePublicReadSlot()
  try {
    const client = await createPublicPgClient({
      connectionString: binding.connectionString,
      connectionTimeoutMillis: 3000,
      query_timeout: 5000,
    })
    let closing: Promise<void> | undefined
    const close = () => (closing ??= client.end())
    const signal = publicReadScope()?.signal
    const abort = () => { void close().catch(() => undefined) }
    signal?.addEventListener('abort', abort, { once: true })
    let transactionOpen = false
    try {
      if (signal?.aborted) throw new Error('CA_TEST_READ_ABORTED')
      await client.connect()
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
      transactionOpen = true
      await client.query("SET LOCAL statement_timeout = '5s'")
      const requireProof = async (sql: string, params: unknown[]) => {
        const { rows: [proof] } = await client.query<{ approved: boolean }>(sql, params)
        if (proof?.approved !== true) throw new Error('CA_TEST_IDENTITY_REJECTED')
      }
      await requireProof(loginProof, [LOGIN, RUNTIME_ROLE])
      await client.query(`SET LOCAL ROLE ${RUNTIME_ROLE}`)
      await requireProof(runtimeRoleProof, [RUNTIME_ROLE, READER])
      await client.query('SET LOCAL ROLE dpg_catalog_ro')
      await requireProof(grantProof, [READER, PUBLIC_VIEWS])

      if ('taxonomy' in selection) {
        return (await client.query<Row>(`
          SELECT DISTINCT type48 FROM dpg_catalog.public_card
          WHERE market = 'VN' AND ($1::text IS NULL OR brand = $1)
          ORDER BY type48
        `, [selection.brand])).rows
      }
      if ('code' in selection) {
        const { rows: matches } = await client.query<Pick<Row, 'sku_id' | 'product_id'>>(`
          SELECT DISTINCT sku_id, product_id FROM dpg_catalog.public_code_lookup
          WHERE market = 'VN' AND code_key = $1 AND ($2::text IS NULL OR brand = $2)
          ORDER BY sku_id LIMIT 2
        `, [selection.code, selection.brand])
        if (!matches.length) return []
        // Constrain both security-barrier views by exact ids, before the Card aggregation.
        if (selection.detail && matches.length === 1) {
          return (await client.query<Row>(`
            SELECT ${optionColumns}, o.sku_id = $1 AS selected
            FROM dpg_catalog.public_option o
            WHERE o.product_id = $2 AND o.market = 'VN'
            ORDER BY selected DESC, o.mfr_code, o.sku_id
          `, [matches[0].sku_id, matches[0].product_id])).rows
        }
        return (await client.query<Row>(`
          SELECT ${optionColumns} FROM dpg_catalog.public_option o
          JOIN dpg_catalog.public_card c ON c.product_id = o.product_id AND c.brand = o.brand AND c.market = o.market
          WHERE o.sku_id = ANY($1::bigint[]) AND c.product_id = ANY($2::bigint[]) AND o.market = 'VN'
          ORDER BY o.sku_id
        `, [matches.map(match => match.sku_id), matches.map(match => match.product_id)])).rows
      }

      const types = groupTypes.get(selection.type) ?? [selection.type]
      // Migrations can arrive before or after this Worker. The original three-view reads remain available.
      const { rows: [contract] } = selection.includeFacets
        ? await client.query<{ available: boolean }>(
          "SELECT to_regprocedure('dpg_catalog.read_public_facets(text[])') IS NOT NULL AS available")
        : { rows: [] }
      if (!contract?.available && selection.facets) throw new Error('CA_TEST_FACETS_UNAVAILABLE')

      const facets = contract?.available ? (await client.query<Facet>(`
        SELECT attribute_key, label_vi, value_type, unit, jsonb_agg(DISTINCT jsonb_build_object('value', value, 'label', value_label)) AS values
        FROM dpg_catalog.read_public_facets($1::text[])
        GROUP BY attribute_key, label_vi, value_type, unit
        HAVING count(DISTINCT value) > 1 ORDER BY attribute_key
      `, [types])).rows : []

      // Apply all filters to each eligible Option before choosing a representative Card.
      const facetJoin = selection.facets ? `
        AND NOT EXISTS (
          SELECT 1 FROM jsonb_each($8::jsonb) AS wanted(key, allowed)
          WHERE NOT EXISTS (
            SELECT 1 FROM facts f WHERE f.sku_id = o.sku_id AND f.attribute_key = wanted.key
              AND wanted.allowed ? f.value
          )
        )` : ''
      const facts = selection.facets ? 'facts AS MATERIALIZED (SELECT * FROM dpg_catalog.read_public_facets($1::text[])), ' : ''
      const args: unknown[] = [types, selection.brand, selection.eligibility, selection.minPrice, selection.maxPrice, selection.offset, PAGE_SIZE]
      if (selection.facets) args.push(JSON.stringify(selection.facets))
      const { rows } = await client.query<Row>(`
        WITH ${facts}representatives AS (
          SELECT DISTINCT ON (o.product_id) o.sku_id, o.product_id
          FROM dpg_catalog.public_option o
          WHERE o.market = 'VN' AND o.type48 = ANY($1::text[]) AND ($2::text IS NULL OR o.brand = $2)
            AND ($3::text IS NULL OR ($3 = 'buy' AND o.can_buy) OR ($3 = 'quote-only' AND o.can_quote AND NOT o.can_buy))
            AND ($4::numeric IS NULL OR o.price >= $4) AND ($5::numeric IS NULL OR o.price <= $5)
            ${facetJoin}
          ORDER BY o.product_id, o.price ASC NULLS LAST, o.sku_id
        ), summary AS (SELECT count(*)::int AS total_cards FROM representatives),
        page AS (SELECT * FROM representatives ORDER BY product_id LIMIT $7 OFFSET $6)
        SELECT ${optionColumns}, summary.total_cards FROM summary
        LEFT JOIN page ON true LEFT JOIN dpg_catalog.public_option o ON o.sku_id = page.sku_id
        ORDER BY o.product_id
      `, args)
      return { rows: rows.filter(row => row.sku_id !== null), total: rows[0]?.total_cards ?? 0, facets }

    } finally {
      // End the transaction explicitly before releasing a transaction-pooled Hyperdrive session.
      // ROLLBACK also clears SET LOCAL ROLE and works for successful read-only requests.
      try {
        if (transactionOpen && !signal?.aborted) await client.query('ROLLBACK')
      } finally {
        signal?.removeEventListener('abort', abort)
        await close().catch(() => undefined)
      }
    }
  } finally {
    release()
  }
}

function parse(search: URLSearchParams): Selection | null {
  const keys = [...search.keys()].filter(key => !key.startsWith('facet.'))
  if (new Set(keys).size !== keys.length) return null
  const brand = search.get('brand')
  if (brand !== null && brand !== 'INAX' && brand !== 'TOTO') return null
  if (search.has('taxonomy')) {
    return search.get('taxonomy') === '1' && [...search.keys()].every(key => ['taxonomy', 'brand'].includes(key))
      ? { taxonomy: true, brand } : null
  }
  const raw = search.get('code')
  if (raw !== null) {
    const detail = search.get('detail')
    if ((detail !== null && detail !== '1') || raw.length > 120
      || [...search.keys()].some(key => !['code', 'brand', 'detail'].includes(key))) return null
    const code = raw.toUpperCase().replace(/\s+/g, '')
    return code && code.length <= 120 && !/\p{Cc}/u.test(code) ? { code, brand, ...(detail ? { detail: true as const } : {}) } : null
  }
  if (keys.some(key => !['type', 'brand', 'eligibility', 'min_price', 'max_price', 'page', 'facets'].includes(key))) return null
  const includeFacets = search.get('facets')
  if (includeFacets !== null && includeFacets !== '1') return null
  const selections = [...search].filter(([key]) => key.startsWith('facet.'))
  if (selections.length > 24 || (selections.length && !includeFacets)) return null
  const facets: Record<string, string[]> = Object.create(null)
  for (const [key, value] of selections) {
    const attribute = key.slice(6)
    if (!/^[a-z][a-z0-9_]{1,47}$/.test(attribute) || !value || value.length > 120 || /\p{Cc}/u.test(value)) return null
    const values = facets[attribute] ??= []
    if (!values.includes(value)) values.push(value)
  }
  const type = search.get('type') ?? ''
  const eligibility = search.get('eligibility')
  const page = search.get('page') ?? '1'
  if ((!typeIds.has(type) && !groupTypes.has(type)) || !/^[1-9]\d?$/.test(page)
    || (eligibility !== null && !['buy', 'quote-only'].includes(eligibility))) return null
  const min = search.get('min_price')
  const max = search.get('max_price')
  const isVnd = (value: string | null) => value === null || /^[1-9]\d{0,11}$/.test(value)
  if (!isVnd(min) || !isVnd(max) || (min !== null && max !== null && Number(min) > Number(max))) return null
  return {
    type, brand, eligibility, minPrice: min === null ? null : Number(min), maxPrice: max === null ? null : Number(max),
    offset: (Number(page) - 1) * PAGE_SIZE,
    ...(includeFacets ? { includeFacets: true as const } : {}),
    ...(selections.length ? { facets } : {}),
  }
}

function money(value: Row['price']) {
  const vnd = Number(value)
  return Number.isSafeInteger(vnd) && vnd > 0 ? vnd : null
}

function media(row: Row) {
  if (!row.image_url || !['delivered', 'live_cdn'].includes(row.image_state)) return null
  try {
    const url = new URL(row.image_url)
    if (url.protocol === 'https:' && IMAGE_HOSTS.has(url.hostname) && !url.username && !url.password && !url.port) {
      // The public view proves delivery but does not identify the image's source Option.
      return { url: url.href, state: row.image_state, option_attribution: 'unverified' }
    }
  } catch { /* No usable image. */ }
  return null
}

function option(row: Row) {
  return {
    sku_id: row.sku_id, card_id: row.product_id, product_key: row.product_key, code: row.mfr_code,
    brand: row.brand, market: row.market, type: row.type48, name: row.name, label: row.option_label,
    currency: 'VND', price: money(row.price), list_price: money(row.list_price), sale_price: money(row.sale_price),
    price_basis: row.price_basis, can_buy: row.can_buy, can_quote: row.can_quote, can_index: row.can_index, media: media(row),
  }
}

export async function serveTestCatalogue(request: Request, binding: unknown, readOptions = read) {
  const respond = (status: number, payload: unknown) => new Response(
    request.method === 'HEAD' ? null : JSON.stringify(payload),
    { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': PRIVATE_CACHE_CONTROL } },
  )
  const selection = parse(new URL(request.url).searchParams)
  if (!selection) return respond(400, { error: 'INVALID_SELECTION' })
  if (!binding || typeof binding !== 'object'
    || typeof (binding as TestPublicBinding).connectionString !== 'string'
    || !(binding as TestPublicBinding).connectionString) {
    return respond(503, { error: 'CATALOGUE_UNAVAILABLE' })
  }
  try {
    const result = await withPublicReadScope(request.signal, () => readOptions(selection, binding as TestPublicBinding))
    const rows = Array.isArray(result) ? result : result.rows
    if ('taxonomy' in selection) {
      return respond(200, { types: rows.map(row => row.type48).filter(type => typeIds.has(type)) })
    }
    if ('code' in selection) {
      if (!rows.length) return respond(404, { error: 'OPTION_UNAVAILABLE' })
      if (selection.detail) {
        const selected = rows.find(row => row.selected === true)
        if (selected) return respond(200, { option: option(selected), variants: rows.map(option) })
        if (rows.length > 1) return respond(409, { error: 'AMBIGUOUS_CODE', choices: rows.map(option) })
      }
      if (rows.length > 1) return respond(409, { error: 'AMBIGUOUS_CODE' })
      return respond(200, { option: option(rows[0]) })
    }
    return respond(200, { cards: rows.map(row => ({ id: row.product_id, option: option(row) })), page_size: PAGE_SIZE, total_cards: Array.isArray(result) ? rows[0]?.total_cards ?? (selection.offset ? null : rows.length) : result.total, ...(selection.includeFacets ? { facets: Array.isArray(result) ? [] : result.facets } : {}) })
  } catch {
    return respond(503, { error: 'CATALOGUE_UNAVAILABLE' })
  }
}
