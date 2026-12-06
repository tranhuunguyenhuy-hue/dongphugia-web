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

type Browse = { type: string; brand: string | null; eligibility: string | null; minPrice: number | null; maxPrice: number | null; offset: number }
type Exact = { code: string; brand: string | null }
type Selection = Browse | Exact
type Row = {
  sku_id: string; product_id: string; brand: string; market: string; mfr_code: string; name: string;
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

      if ('code' in selection) {
        const { rows: matches } = await client.query<Pick<Row, 'sku_id' | 'product_id'>>(`
          SELECT DISTINCT sku_id, product_id FROM dpg_catalog.public_code_lookup
          WHERE market = 'VN' AND code_key = $1 AND ($2::text IS NULL OR brand = $2)
          ORDER BY sku_id LIMIT 2
        `, [selection.code, selection.brand])
        if (!matches.length) return []
        // Constrain both security-barrier views by exact ids, before the Card aggregation.
        return (await client.query<Row>(`
          SELECT ${optionColumns} FROM dpg_catalog.public_option o
          JOIN dpg_catalog.public_card c ON c.product_id = o.product_id AND c.brand = o.brand AND c.market = o.market
          WHERE o.sku_id = ANY($1::bigint[]) AND c.product_id = ANY($2::bigint[]) AND o.market = 'VN'
          ORDER BY o.sku_id
        `, [matches.map(match => match.sku_id), matches.map(match => match.product_id)])).rows
      }

      // Apply eligibility before selecting the representative, so a Card cannot combine
      // different Options to satisfy its filters or display another Option's price/media.
      return (await client.query<Row>(`
        SELECT DISTINCT ON (o.product_id) ${optionColumns} FROM dpg_catalog.public_option o
        WHERE o.market = 'VN' AND o.type48 = $1 AND ($2::text IS NULL OR o.brand = $2)
          AND ($3::text IS NULL OR ($3 = 'buy' AND o.can_buy) OR ($3 = 'quote-only' AND o.can_quote AND NOT o.can_buy))
          AND ($4::numeric IS NULL OR o.price >= $4) AND ($5::numeric IS NULL OR o.price <= $5)
        ORDER BY o.product_id, o.price ASC NULLS LAST, o.sku_id LIMIT 24 OFFSET $6
      `, [selection.type, selection.brand, selection.eligibility, selection.minPrice, selection.maxPrice, selection.offset])).rows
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
  if (new Set(search.keys()).size !== search.size) return null
  const brand = search.get('brand')
  if (brand !== null && brand !== 'INAX' && brand !== 'TOTO') return null
  const raw = search.get('code')
  if (raw !== null) {
    if (raw.length > 120 || [...search.keys()].some(key => !['code', 'brand'].includes(key))) return null
    const code = raw.toUpperCase().replace(/\s+/g, '')
    return code && code.length <= 120 && !/\p{Cc}/u.test(code) ? { code, brand } : null
  }
  if ([...search.keys()].some(key => !['type', 'brand', 'eligibility', 'min_price', 'max_price', 'page'].includes(key))) return null
  const type = search.get('type') ?? ''
  const eligibility = search.get('eligibility')
  const page = search.get('page') ?? '1'
  if (!/^T\d{2}(\.\d{2})?$/.test(type) || !/^[1-9]\d?$/.test(page)
    || (eligibility !== null && !['buy', 'quote-only'].includes(eligibility))) return null
  const min = search.get('min_price')
  const max = search.get('max_price')
  const isVnd = (value: string | null) => value === null || /^[1-9]\d{0,11}$/.test(value)
  if (!isVnd(min) || !isVnd(max) || (min !== null && max !== null && Number(min) > Number(max))) return null
  return {
    type, brand, eligibility, minPrice: min === null ? null : Number(min), maxPrice: max === null ? null : Number(max),
    offset: (Number(page) - 1) * 24,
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
    const rows = await withPublicReadScope(request.signal, () => readOptions(selection, binding as TestPublicBinding))
    if ('code' in selection) {
      if (!rows.length) return respond(404, { error: 'OPTION_UNAVAILABLE' })
      if (rows.length > 1) return respond(409, { error: 'AMBIGUOUS_CODE' })
      return respond(200, { option: option(rows[0]) })
    }
    return respond(200, { cards: rows.map(row => ({ id: row.product_id, option: option(row) })), page_size: 24 })
  } catch {
    return respond(503, { error: 'CATALOGUE_UNAVAILABLE' })
  }
}
