export const testRef = 'uybumsnyqpwcidjxmfsv'
export const normalizeCode = value => value.trim().toUpperCase().replace(/\s+/g, '')

const demo = {
  brand: 'MẪU', market: 'VN', provenance: 'fixture', type: 'T04.01',
  buy: true, quote: true, media: null, finish: null, variant: null,
}

export const fixtureOptions = [
  { ...demo, product: 'fixture-tap', sku: 'M2-TAP#A', name: 'Vòi lavabo mô phỏng', price: 3200000, old: 3800000,
    aliases: ['M2-AMBIGUOUS'], variant: 'Cấu hình mẫu A', spec: ['Nóng lạnh', 'Lắp trên bàn'], install: 250000, remove: 80000, voucher: 200000, stack: true },
  { ...demo, product: 'fixture-tap', sku: 'M2-TAP#B', name: 'Vòi lavabo mô phỏng', price: 3700000, old: 4200000,
    aliases: ['M2-AMBIGUOUS'], variant: 'Cấu hình mẫu B', spec: ['Lạnh', 'Gắn tường'], install: 250000, remove: 80000, voucher: 200000, stack: false },
  { ...demo, product: 'fixture-quote', sku: 'M2-RFQ', name: 'Vòi lavabo · mẫu báo giá', price: null, buy: false, spec: ['Nóng lạnh', 'Gắn tường'] },
  { ...demo, product: 'fixture-other', sku: 'M2-OTHER', name: 'Vòi lavabo · mẫu lắp bàn', price: 2400000, spec: ['Lạnh', 'Lắp trên bàn'] },
]

// CA-UAT-02 B and #623/7454155884. Only acknowledged identity and display limits.
const pilotReference = [
  { product: '716', sku: 'TLG03308BB', finish: null },
  { product: '716', sku: 'TLG03308BB#MBL', finish: null },
  ...['BBR', 'BFG', 'BN', 'PBR', 'PFG', 'PN'].map(suffix => ({ product: '704', sku: 'TLG01309BB#' + suffix, generic: true, quote: true })),
].map(option => ({
  brand: 'TOTO', market: 'VN', provenance: 'pilot-receipt', type: 'T04.01',
  name: 'Vòi lavabo ' + option.sku, price: null, buy: false, quote: false, spec: [],
  ...option,
}))

export const offlineCatalogue = [...pilotReference, ...fixtureOptions]
const pilotCodes = pilotReference.map(row => row.sku)
const heldControlCodes = ['CS767CRW25#XW', 'L501CW', 'LT533RXW']

export function makeCatalogue(options, status) {
  const cards = new Map()
  const rows = options.map(row => ({
    ...row, key: [row.brand, row.market, row.sku].join('|'),
    spec: row.spec ?? [], fixture: row.provenance === 'fixture',
  }))
  for (const row of rows) {
    const key = [row.brand, row.market, row.product].join('|')
    const card = cards.get(key) ?? {
      id: key, brand: row.brand, name: row.name, type: row.type, uat: row.fixture, options: [],
    }
    card.options.push({
      ...row, code: row.sku, photo: row.media,
      finish: row.finish ?? row.variant ?? row.sku,
      eligibility: row.fixture && row.buy ? 'buy' : row.quote && !row.buy ? 'quote' : 'detail',
    })
    cards.set(key, card)
  }
  return { cards: [...cards.values()], options: rows, status }
}

export function exactMatches(options, value) {
  const code = normalizeCode(value)
  return code ? options.filter(row => [row.sku, ...(row.aliases ?? [])].some(alias => normalizeCode(alias) === code)) : []
}

export function assertTestConnection(value) {
  const url = new URL(value)
  const username = decodeURIComponent(url.username)
  const pooler = /^[a-z0-9-]+\.pooler\.supabase\.com$/.test(url.hostname) && username.endsWith('.' + testRef)
  const direct = url.hostname === `db.${testRef}.supabase.co`
  const login = pooler ? username.slice(0, -testRef.length - 1) : username
  const reserved = /^(?:postgres|supabase_.*|service_role|anon|authenticated)$/
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !(direct || pooler) ||
      !/^[a-z_][a-z0-9_]*$/.test(login) || reserved.test(login) || url.pathname !== '/postgres' ||
      !url.password || url.search || url.hash || !['', '5432', '6543'].includes(url.port)) {
    throw new Error('TEST reference or read-only login is unverified')
  }
  return url
}

const money = value => {
  const number = Number(value)
  return Number.isSafeInteger(number) && number > 0 ? number : null
}

export async function readTestCatalogue(uri) {
  const url = assertTestConnection(uri)
  const { Client } = await import('pg')
  const client = new Client({
    host: url.hostname, port: Number(url.port || 5432), database: 'postgres',
    user: decodeURIComponent(url.username), password: decodeURIComponent(url.password),
    ssl: { rejectUnauthorized: true }, connectionTimeoutMillis: 6000, query_timeout: 7000,
  })
  try {
    await client.connect()
    await client.query('BEGIN READ ONLY')
    const { rows: [login] } = await client.query(`
      SELECT NOT (r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls)
             AND NOT pg_has_role(current_user, 'dpg_catalog_rw', 'MEMBER')
             AND pg_has_role(current_user, 'dpg_catalog_ro', 'SET')
             AND NOT has_schema_privilege('dpg_catalog', 'CREATE')
             AND NOT has_table_privilege('dpg_catalog.sku', 'INSERT,UPDATE,DELETE,TRUNCATE,SELECT') AS approved
      FROM pg_roles r WHERE r.rolname=current_user AND session_user=current_user
    `)
    if (!login?.approved) throw new Error('CA login capability proof failed')
    await client.query('SET LOCAL ROLE dpg_catalog_ro')
    const { rows: [identity] } = await client.query(`
      SELECT current_user::text AS role, current_setting('transaction_read_only') AS read_only,
             has_table_privilege('dpg_catalog.public_option', 'SELECT') AS can_read,
             has_table_privilege('dpg_catalog.sku', 'INSERT,UPDATE,DELETE,TRUNCATE,SELECT') AS can_write
    `)
    if (identity.role !== 'dpg_catalog_ro' || identity.read_only !== 'on' || !identity.can_read || identity.can_write) {
      throw new Error('CA role proof failed')
    }
    const { rows } = await client.query(`
      SELECT DISTINCT o.sku_id, o.product_id, o.mfr_code, o.name, o.type48, o.option_label,
             o.price, o.list_price, o.can_buy, o.can_quote, o.image_url, o.image_state
      FROM dpg_catalog.public_option o
      JOIN dpg_catalog.public_card p USING (product_id)
      WHERE o.brand = 'TOTO' AND o.market = 'VN' AND o.mfr_code = ANY($1)
      ORDER BY o.sku_id
    `, [pilotCodes])
    const lookup = await client.query(`
      SELECT DISTINCT l.code_key, l.sku_id FROM dpg_catalog.public_code_lookup l
      JOIN dpg_catalog.public_option o USING (sku_id)
      WHERE o.brand = 'TOTO' AND o.market = 'VN'
        AND (o.mfr_code = ANY($1) OR l.code_key = ANY($2))
    `, [pilotCodes, heldControlCodes.map(normalizeCode)])
    if (!rows.length || lookup.rows.some(row => heldControlCodes.map(normalizeCode).includes(row.code_key))) {
      throw new Error('CA sample or held protection could not be verified')
    }
    await client.query('ROLLBACK')
    return rows.map(row => ({
      product: row.product_id, sku: row.mfr_code, name: row.name, type: row.type48,
      brand: 'TOTO', market: 'VN', provenance: 'test-read', finish: row.option_label,
      price: money(row.price), old: money(row.list_price), buy: row.can_buy, quote: row.can_quote,
      generic: row.mfr_code.startsWith('TLG01309BB#'),
      media: ['delivered', 'live_cdn'].includes(row.image_state) && /^https:\/\/(?:dpg-products|dpg-media-staging)\.b-cdn\.net\//.test(row.image_url)
        ? row.image_url : null,
      aliases: lookup.rows.filter(alias => alias.sku_id === row.sku_id).map(alias => alias.code_key),
    }))
  } finally {
    await client.end().catch(() => {})
  }
}
