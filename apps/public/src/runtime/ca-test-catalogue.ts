import { acquirePublicReadSlot, withPublicReadScope } from './public-read-scope'
import { PRIVATE_CACHE_CONTROL } from '../worker-policy'

const TEST_REF = 'uybumsnyqpwcidjxmfsv'
const READER = 'dpg_catalog_ro'
const PUBLIC_VIEWS = ['public_card', 'public_option', 'public_code_lookup']
const IMAGE_HOSTS = new Set(['dpg-products.b-cdn.net', 'dpg-media-staging.b-cdn.net'])

export function testConnection(value: string) {
  const url = new URL(value)
  const user = decodeURIComponent(url.username)
  const suffix = `.${TEST_REF}`
  const pooler = /^[a-z0-9-]+\.pooler\.supabase\.com$/.test(url.hostname) && user.endsWith(suffix)
  const direct = url.hostname === `db.${TEST_REF}.supabase.co`
  const login = pooler ? user.slice(0, -suffix.length) : user
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !(direct || pooler)
    || !/^[a-z_][a-z0-9_]*$/.test(login) || /^(postgres|supabase_.*|service_role|anon|authenticated)$/.test(login)
    || url.pathname !== '/postgres' || !url.password || url.search || url.hash
    || !['', '5432'].includes(url.port)) {
    throw new Error('CA_TEST_CONNECTION_REJECTED')
  }
  return {
    login,
    config: {
      host: url.hostname, port: 5432, database: 'postgres', user, password: decodeURIComponent(url.password),
      ssl: { rejectUnauthorized: true }, connectionTimeoutMillis: 6000, query_timeout: 7000,
    },
  }
}

const loginProof = `
  SELECT NOT (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls)
    AND rolcanlogin AND session_user = $1 AND current_user = session_user
    AND pg_has_role(current_user, 'dpg_catalog_ro', 'SET')
    AND NOT pg_has_role(current_user, 'dpg_catalog_ro', 'USAGE')
    AND NOT pg_has_role(current_user, 'dpg_catalog_rw', 'MEMBER') AS approved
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

type Browse = { type: string; brand: string | null; eligibility: string | null; offset: number }
type Exact = { code: string; brand: string | null }
type Selection = Browse | Exact
type Row = {
  sku_id: string; product_id: string; brand: string; market: string; mfr_code: string; name: string;
  product_key: string; type48: string; option_label: string | null; price: string | number | null;
  list_price: string | number | null; sale_price: string | number | null; price_basis: string | null;
  can_buy: boolean; can_quote: boolean; can_index: boolean; image_url: string | null; image_state: string;
}

const optionColumns = `o.sku_id, c.product_id, o.brand, o.market, o.mfr_code, c.name, c.product_key, o.type48,
  o.option_label, o.price, o.list_price, o.sale_price, o.price_basis, o.can_buy, o.can_quote,
  o.can_index, o.image_url, o.image_state`
const optionAndCard = `dpg_catalog.public_option o
  JOIN dpg_catalog.public_card c ON c.product_id = o.product_id AND c.brand = o.brand AND c.market = o.market`

async function read(selection: Selection, secret: string) {
  const { login, config } = testConnection(secret)
  const release = await acquirePublicReadSlot()
  try {
    const { Client } = await import('pg')
    const client = new Client(config)
    try {
      await client.connect()
      await client.query('BEGIN READ ONLY')
      await client.query("SET LOCAL statement_timeout = '5s'")
      const requireProof = async (sql: string, params: unknown[]) => {
        const { rows: [proof] } = await client.query<{ approved: boolean }>(sql, params)
        if (proof?.approved !== true) throw new Error('CA_TEST_IDENTITY_REJECTED')
      }
      await requireProof(loginProof, [login])
      await requireProof(grantProof, [login, []])
      await client.query('SET LOCAL ROLE dpg_catalog_ro')
      await requireProof(grantProof, [READER, PUBLIC_VIEWS])

      if ('code' in selection) {
        return (await client.query<Row>(`
          SELECT DISTINCT ${optionColumns} FROM ${optionAndCard}
          JOIN dpg_catalog.public_code_lookup l ON l.sku_id = o.sku_id AND l.brand = o.brand AND l.market = o.market
          WHERE l.market = 'VN' AND l.code_key = $1 AND ($2::text IS NULL OR l.brand = $2)
          ORDER BY o.sku_id LIMIT 2
        `, [selection.code, selection.brand])).rows
      }

      // Apply eligibility before selecting the representative, so a Card cannot combine
      // different Options to satisfy its filters or display another Option's price/media.
      return (await client.query<Row>(`
        SELECT DISTINCT ON (c.product_id) ${optionColumns} FROM ${optionAndCard}
        WHERE o.market = 'VN' AND o.type48 = $1 AND ($2::text IS NULL OR o.brand = $2)
          AND ($3::text IS NULL OR ($3 = 'buy' AND o.can_buy) OR ($3 = 'quote-only' AND o.can_quote AND NOT o.can_buy))
        ORDER BY c.product_id, o.price ASC NULLS LAST, o.sku_id LIMIT 24 OFFSET $4
      `, [selection.type, selection.brand, selection.eligibility, selection.offset])).rows
    } finally {
      // Closing the request-owned session rolls back the read-only transaction on all paths.
      await client.end().catch(() => undefined)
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
    return /^[A-Z0-9][A-Z0-9#_./()+,-]{0,119}$/.test(code) ? { code, brand } : null
  }
  if ([...search.keys()].some(key => !['type', 'brand', 'eligibility', 'page'].includes(key))) return null
  const type = search.get('type') ?? ''
  const eligibility = search.get('eligibility')
  const page = search.get('page') ?? '1'
  if (!/^T\d{2}(\.\d{2})?$/.test(type) || !/^[1-9]\d?$/.test(page)
    || (eligibility !== null && !['buy', 'quote-only'].includes(eligibility))) return null
  return { type, brand, eligibility, offset: (Number(page) - 1) * 24 }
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

export async function serveTestCatalogue(request: Request, secret: unknown, readOptions = read) {
  const respond = (status: number, payload: unknown) => new Response(
    request.method === 'HEAD' ? null : JSON.stringify(payload),
    { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': PRIVATE_CACHE_CONTROL } },
  )
  const selection = parse(new URL(request.url).searchParams)
  if (!selection) return respond(400, { error: 'INVALID_SELECTION' })
  if (typeof secret !== 'string' || !secret) return respond(503, { error: 'CATALOGUE_UNAVAILABLE' })
  try {
    const rows = await withPublicReadScope(request.signal, () => readOptions(selection, secret))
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
