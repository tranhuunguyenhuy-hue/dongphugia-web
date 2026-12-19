import type { Env } from '../env'
import { afterResponse, dbOverloaded, features, optionalRead, withCatalogue, type Q } from './db'
import type { BrandTypeCounts } from './brands'
import { groupOf, typesFor } from './taxonomy'
import { legacyHtml, renderContent } from '../render/richtext'

export const PAGE_SIZE = 24
// Approved category covers (Design Lab) used as the default image of an information-only PDP without verified media.
const DEFAULT_COVER: Record<string, string> = { T01: 't01-bon-cau', T02: 't02-nap-bon-cau', T03: 't03-lavabo', T04: 't04-voi-sen', T05: 't05-bon-tam', T06: 't06-bon-tieu-bidet', T07: 't07-guong-tu-guong', T08: 't08-phu-kien', T09: 't09-may-say-tay', T10: 't10-phu-tung-lap-dat' }
const defaultCover = (type48: string) => `/d/patterns/home/assets/category-covers-v1/${DEFAULT_COVER[groupOf(type48)] ?? DEFAULT_COVER.T08}.webp`
const IMAGE_HOSTS = new Set(['dpg-products.b-cdn.net', 'dpg-media-staging.b-cdn.net'])

// Design Product Card model (design/v1/patterns/shared-product-card/product-card-v1.js).
export interface CardOption {
  code: string; skuId: string; price: number | null; old: number | null; photo: string | null
  eligibility: 'buy' | 'detail'; info?: boolean; spec: string[]; voucher: number; finish: string | null; color: string | null; colorName?: string | null
}
export interface Card { id: string; brand: string; name: string; type: string; options: CardOption[]; total?: number }
export interface Facet { key: string; label: string; unit: string | null; kind: string; values: { value: string; label: string }[] }

export interface Row {
  sku_id: string; product_id: string; brand: string; mfr_code: string; name: string; type48: string
  option_label: string | null; price: string | number | null; list_price: string | number | null
  can_buy: boolean; can_quote: boolean; image_url: string | null; image_state: string; total_cards?: number | null; selected?: boolean
  market?: string; sale_price?: string | number | null; price_basis?: string | null; can_index?: boolean
  /** Information-only PDP row (read_public_display): no price, no buy/quote/index claim, default image when no verified media. */
  display?: boolean
}
export const OPTION_COLS = `o.sku_id, o.product_id, o.brand, o.mfr_code, o.name, o.type48, o.option_label, o.price,
  o.list_price, o.can_buy, o.can_quote, o.image_url, o.image_state, o.market, o.sale_price, o.price_basis, o.can_index`

export const money = (v: unknown) => { const n = Number(v); return Number.isSafeInteger(n) && n > 0 ? n : null }
export function photo(row: Row) {
  if (!row.image_url || !['delivered', 'live_cdn'].includes(row.image_state)) return null
  try {
    const u = new URL(row.image_url)
    return u.protocol === 'https:' && IMAGE_HOSTS.has(u.hostname) && !u.username && !u.password && !u.port ? u.href : null
  } catch { return null }
}

// Two spec slots per group, mirroring the Design Lab attributeMap; unknown facts stay blank (never invented).
const SPEC_KEYS: Record<string, string[][]> = {
  T01: [['toilet_outlet_form'], ['toilet_seat_kind']],
  T02: [['seat_kind'], []],
  T03: [[], ['mounting']],
  T04: [['water_temperature'], ['faucet_mounting', 'shower_installation']],
  T05: [[], ['bath_function']],
}

export interface Extras {
  voucher: number; voucherTerms: { stacking: string | null; appliesTo: string | null } | null
  attributes: { key: string; label: string; value: string; order: number }[]; color: string | null
  media: { url: string; role: string; kind: string | null; order?: number | null }[]
  content: { short: string; long: string; highlights: string[]; source: 'approved' | 'legacy' } | null
}
export interface Ctx { facts: Map<string, Map<string, string>>; extras: Map<string, Extras> }

// Media shown publicly: https, selected rights, allowlisted hosts (DPG CDN + manufacturer sites under manufacturer_authorized rights).
const MEDIA_RIGHTS = new Set(['dpg_existing', 'manufacturer_authorized'])
const MANUFACTURER_HOST = /(^|\.)(toto\.com|toto\.com\.vn|inax\.com\.vn|lixil\.com\.vn|lixil\.com)$/
function safeMedia(url: string | null, rights: string | null): string | null {
  if (!url || !rights || !MEDIA_RIGHTS.has(rights)) return null
  try {
    const u = new URL(url)
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return null
    if (IMAGE_HOSTS.has(u.hostname) || (rights === 'manufacturer_authorized' && MANUFACTURER_HOST.test(u.hostname))) return u.href
  } catch { /* not a URL (storage ref) */ }
  return null
}
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? v : null
const viNum = (n: number) => new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 3 }).format(n)
/** Structured attribute values (dimensions/range JSON) -> display text; anything unexpected is dropped, not guessed. */
export function formatAttribute(value: string, type: string | null, unit: string | null): string | null {
  if (!value) return null
  if (type !== 'dimensions' && type !== 'range') return value.trim() || null
  let j: Record<string, unknown>
  try { j = JSON.parse(value) } catch { return null }
  const u = typeof j.unit === 'string' ? j.unit : unit ?? ''
  if (type === 'dimensions') {
    const parts = [['Dài', num(j.length)], ['Rộng', num(j.width)], ['Cao', num(j.height)]].filter(([, v]) => v !== null) as [string, number][]
    return parts.length ? parts.map(([l, v]) => `${l} ${viNum(v)}`).join(' × ') + (u ? ` ${u}` : '') : null
  }
  const lo = num(j.min), hi = num(j.max)
  if (lo === null && hi === null) return null
  return (lo !== null && hi !== null ? (lo === hi ? viNum(lo) : `${viNum(lo)}–${viNum(hi)}`) : viNum((lo ?? hi)!)) + (u ? ` ${u}` : '')
}

function toOption(row: Row, ctx: Ctx): CardOption {
  const price = money(row.price)
  const list = money(row.list_price)
  const f = ctx.facts.get(String(row.sku_id))
  const x = ctx.extras.get(String(row.sku_id))
  const slots = SPEC_KEYS[groupOf(row.type48)] ?? []
  const spec = slots.map(keys => { for (const k of keys) { const v = f?.get(k); if (v) return v } return '' })
  const buy = !!(row.can_buy && price)
  return {
    code: row.mfr_code, skuId: String(row.sku_id), price, old: price && list && list > price ? list : null, photo: photo(row) ?? (row.display ? defaultCover(row.type48) : null),
    eligibility: buy ? 'buy' : 'detail', ...(row.display ? { info: true } : {}), spec, voucher: buy && x && x.voucher > 0 && x.voucher < price! ? x.voucher : 0,
    finish: row.option_label && row.option_label.trim() ? row.option_label.trim() : null, color: null, colorName: x?.color ?? null,
  }
}

async function loadCtx(q: Q, rows: Row[]): Promise<Ctx> {
  const skus = rows.map(r => String(r.sku_id))
  const types = [...new Set(rows.map(r => r.type48))]
  if (!skus.length || !types.length) return { facts: new Map(), extras: new Map() }
  const [factRows, extraRows] = await Promise.all([
    q<{ sku_id: string; attribute_key: string; value_label: string }>(
      `SELECT sku_id, attribute_key, value_label FROM dpg_catalog.read_public_facets($1::text[]) WHERE sku_id = ANY($2::bigint[])`, [types, skus]).catch(() => { throw new Error('CATALOGUE_DATA_UNAVAILABLE') }),
    q<{ sku_id: string; kind: string; key: string | null; label: string | null; value: string | null; value_type: string | null; unit: string | null; display_order: number | null; url: string | null; role: string | null; rights: string | null }>(
      `SELECT * FROM dpg_catalog.read_public_option_extras($1::bigint[])`, [skus.slice(0, 100)]).catch(() => { throw new Error('CATALOGUE_DATA_UNAVAILABLE') }),
  ])
  return buildCtx(factRows, extraRows)
}

function buildCtx(factRows: FactRow[], extraRows: ExtraRow[]): Ctx {
  const facts = new Map<string, Map<string, string>>(), extras = new Map<string, Extras>()
  for (const r of factRows) {
    const m = facts.get(String(r.sku_id)) ?? new Map<string, string>()
    if (!m.has(r.attribute_key)) m.set(r.attribute_key, r.value_label)
    facts.set(String(r.sku_id), m)
  }
  for (const r of extraRows) {
    const id = String(r.sku_id)
    const x = extras.get(id) ?? { voucher: 0, voucherTerms: null, attributes: [], color: null, media: [], content: null }
    if (r.kind === 'voucher') { const v = Number(r.value); if (Number.isSafeInteger(v) && v > 0) { x.voucher = v; x.voucherTerms = { stacking: r.label, appliesTo: r.value_type } } }
    else if (r.kind === 'attribute' && r.key && r.label) {
      const value = formatAttribute(r.value ?? '', r.value_type, r.unit)
      if (value && !x.attributes.some(a => a.key === r.key && a.value === value)) x.attributes.push({ key: r.key, label: r.label, value, order: r.display_order ?? 999 })
      if (r.key === 'color_finish' && value) x.color = value
    } else if (r.kind === 'media') {
      const url = safeMedia(r.url, r.rights)
      if (url && !x.media.some(m => m.url === url)) x.media.push({ url, role: r.role ?? 'photo', kind: r.key, order: r.display_order ?? null })
    } else if (r.kind === 'content' && (r.label || r.value)) {
      let highlights: string[] = []
      try { const h = JSON.parse(r.rights ?? '[]'); if (Array.isArray(h)) highlights = h.filter((v): v is string => typeof v === 'string' && !!v.trim()).slice(0, 12) } catch { /* ignore */ }
      const source = r.value_type === 'legacy' ? 'legacy' : 'approved'
      if (!x.content || x.content.source === 'legacy') x.content = { short: (r.label ?? '').trim(), long: r.value ?? '', highlights, source }
    }
    extras.set(id, x)
  }
  // Legacy gallery order (display_order = position on the legacy PDP); media without a legacy position keep their read order after them.
  for (const x of extras.values()) x.media = x.media.map((m, i) => ({ m, i })).sort((a, b) => (a.m.order ?? 1e6) - (b.m.order ?? 1e6) || a.i - b.i).map(({ m }) => m)
  for (const x of extras.values()) x.attributes.sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, 'vi'))
  return { facts, extras }
}

export async function toCardsExport(rows: Row[], q: Q): Promise<Card[]> { return toCards(rows, await loadCtx(q, rows)) }
function toCards(rows: Row[], ctx: Ctx): Card[] {
  return rows.map(r => ({ id: String(r.product_id), brand: r.brand, name: r.name, type: r.type48, options: [toOption(r, ctx)] }))
}

export interface BrowseInput {
  type: string; brand?: string | string[] | null; eligibility?: 'buy' | 'quote-only' | null; minPrice?: number | null; maxPrice?: number | null
  page?: number; sort?: 'asc' | 'desc' | null; facets?: Record<string, string[]>; includeFacets?: boolean; q?: string | null
  /** 'voucher': only SKUs with a valid verified online voucher (read_public_voucher_skus). */
  offer?: 'voucher' | 'sale' | null
}
export interface BrowseResult { cards: Card[]; total: number; page: number; pageSize: number; facets: Facet[]; priceRange: { min: number; max: number } | null; typeCounts: Record<string, number>
  /** Distinct listable Products per brand in the requested type(s), unfiltered (R04 #698: the SEO text names the brands the data proves, not a fixed pair). */
  brandCounts: Record<string, number> }

const SORTS = { asc: 'r.price ASC NULLS LAST, r.product_id', desc: 'r.price DESC NULLS LAST, r.product_id', none: 'r.product_id' } as const

/** #772: a facet that fewer than this share of the listed SKUs carry (a selection could hide the majority of the listing) also offers an explicit "no information" choice, so a selection never silently drops products that merely lack the value. Nothing is hidden. */
export const FACET_UNKNOWN_BELOW = 0.5
/** Reserved value of that choice (no real attribute value uses it). */
export const FACET_UNKNOWN_VALUE = '_none'
const FACET_UNKNOWN_LABEL = 'Chưa có thông tin'

type FacetDefRow = { attribute_key: string; label_vi: string; value_type: string; unit: string | null; values: { value: string; label: string }[] }

export async function browse(env: Env, input: BrowseInput): Promise<BrowseResult> {
  const types = typesFor(input.type)
  if (!types) throw new Error('INVALID_TYPE')
  const page = Math.max(1, Math.min(99, input.page ?? 1))
  return withCatalogue(env, async q => {
    const hasFacets = !!input.facets && Object.keys(input.facets).length > 0
    const withDefs = input.includeFacets !== false
    // #771 A1: when the request needs the facet rows of the requested types (facet definitions and/or a facet filter), they are read ONCE (fx)
    // and shared by the filter, the page's card facts and the definitions, in ONE statement. A row of read_public_facets depends only on its
    // own SKU and type (the types argument only filters), and the page's types are a subset of the requested ones, so the page's card facts
    // are the same rows as the former per-page read. Without either need (client refresh `facets=0`, no filter) nothing extra is read: the card
    // facts keep the page-types read.
    const shared = withDefs || hasFacets
    const fx = shared ? 'fx AS MATERIALIZED (SELECT * FROM dpg_catalog.read_public_facets($1::text[]) WITH ORDINALITY f), ' : ''
    const facetJoin = hasFacets ? `AND NOT EXISTS (
      SELECT 1 FROM jsonb_each($9::jsonb) AS wanted(key, allowed)
      WHERE NOT (EXISTS (SELECT 1 FROM fx f WHERE f.sku_id = o.sku_id AND f.attribute_key = wanted.key AND wanted.allowed ? f.value)
        -- #772: the explicit "no information" choice matches the listed SKUs that carry no value of this facet.
        OR (wanted.allowed ? '${FACET_UNKNOWN_VALUE}' AND NOT EXISTS (SELECT 1 FROM fx f2 WHERE f2.sku_id = o.sku_id AND f2.attribute_key = wanted.key))))` : ''
    const pageFacts = shared ? 'fx f' : 'dpg_catalog.read_public_facets(ARRAY(SELECT DISTINCT type48 FROM pt)) WITH ORDINALITY f'
    const defs = withDefs ? `,
      defs AS (SELECT coalesce(jsonb_agg(to_jsonb(d) ORDER BY d.attribute_key), '[]'::jsonb) AS facet_defs FROM (
        -- #772: below FACET_UNKNOWN_BELOW coverage of the listed SKUs the facet also offers the "no information" choice (never hides a facet or a SKU).
        SELECT g.attribute_key, g.label_vi, g.value_type, g.unit,
          g.values || CASE WHEN g.known < ${FACET_UNKNOWN_BELOW} * (SELECT count(DISTINCT b.sku_id) FROM b)
            THEN jsonb_build_array(jsonb_build_object('value', '${FACET_UNKNOWN_VALUE}', 'label', '${FACET_UNKNOWN_LABEL}')) ELSE '[]'::jsonb END AS values
        FROM (
          SELECT attribute_key, label_vi, value_type, unit, jsonb_agg(DISTINCT jsonb_build_object('value', value, 'label', value_label)) AS values, count(DISTINCT sku_id) AS known
          FROM fx GROUP BY attribute_key, label_vi, value_type, unit HAVING count(DISTINCT value) > 1) g) d)` : ''
    const brands = (Array.isArray(input.brand) ? input.brand : input.brand ? [input.brand] : []).filter(b => /^[A-Za-z0-9 .&-]{1,40}$/.test(b))
    const args: unknown[] = [types, brands.length ? brands : null, input.eligibility ?? null, input.minPrice ?? null, input.maxPrice ?? null,
      (page - 1) * PAGE_SIZE, PAGE_SIZE, input.q ? `%${input.q.replace(/[%_\\]/g, m => '\\' + m)}%` : null]
    if (hasFacets) args.push(JSON.stringify(input.facets))
    const order = SORTS[input.sort ?? 'none']
    // The page-level context (card facts and extras, price range, type/brand counts, facet definitions) rides on the page's FIRST row. row_number()
    // is taken over all matching cards before LIMIT/OFFSET, so the first row of page N has rn = offset + 1 (#771: comparing with 1 left every page
    // after the first without its context and forced two more reads). An empty page has a single row with pg.rn NULL, which carries it too.
    const first = 'pg.rn IS NULL OR pg.rn = $6::bigint + 1'
    // The listable options of the requested types are read once (the view is costly per scan): rows, price range and type counts all derive from it.
    const rows = await q<Row & { ctx_facts: FactRow[] | null; ctx_extras: ExtraRow[] | null; price_lo?: string | null; price_hi?: string | null; type_counts?: Record<string, number> | null; brand_counts?: Record<string, number> | null; facet_defs?: FacetDefRow[] | null }>(`
      WITH ${fx}b AS MATERIALIZED (
        SELECT o.sku_id, o.product_id, o.price, o.type48, o.brand, o.can_buy, o.can_quote, o.name, o.mfr_code
        FROM dpg_catalog.public_option o WHERE o.market = 'VN' AND o.type48 = ANY($1::text[])
      ), r AS (
        SELECT DISTINCT ON (o.product_id) o.sku_id, o.product_id, o.price
        FROM b o
        WHERE ($2::text[] IS NULL OR o.brand = ANY($2::text[]))
          AND ($3::text IS NULL OR ($3 = 'buy' AND o.can_buy) OR ($3 = 'quote-only' AND o.can_quote AND NOT o.can_buy))
          AND ($4::numeric IS NULL OR o.price >= $4) AND ($5::numeric IS NULL OR o.price <= $5)
          AND ($8::text IS NULL OR o.name ILIKE $8 ESCAPE '\\' OR o.mfr_code ILIKE $8 ESCAPE '\\')
          ${facetJoin}
          ${input.offer === 'voucher' ? 'AND o.sku_id IN (SELECT v.sku_id FROM dpg_catalog.read_public_voucher_skus($1::text[]) v)' : ''}
          ${input.offer === 'sale' ? 'AND o.sku_id IN (SELECT s.sku_id FROM dpg_catalog.read_public_sale_skus($1::text[]) s)' : ''}
        ORDER BY o.product_id, o.price ASC NULLS LAST, o.sku_id
      ), summary AS (SELECT count(*)::int AS total_cards FROM r),
      st AS (SELECT (SELECT min(price) FROM b WHERE price > 0) AS price_lo, (SELECT max(price) FROM b WHERE price > 0) AS price_hi,
        (SELECT jsonb_object_agg(type48, n) FROM (SELECT type48, count(DISTINCT product_id)::int AS n FROM b GROUP BY type48) c) AS type_counts,
        (SELECT jsonb_object_agg(brand, n) FROM (SELECT brand, count(DISTINCT product_id)::int AS n FROM b WHERE brand IS NOT NULL GROUP BY brand) c) AS brand_counts),
      pg AS (SELECT r.*, row_number() OVER (ORDER BY ${order}) AS rn FROM r ORDER BY ${order} LIMIT $7 OFFSET $6),
      -- The page's card context (same reads as loadCtx, for exactly these rows) rides on the first row: no extra round trip after the rows.
      -- The page's options are probed by id (InitPlan array): a join to the view would scan all of it.
      pt AS (SELECT b.sku_id, b.type48 FROM b WHERE b.sku_id IN (SELECT sku_id FROM pg)),
      po AS MATERIALIZED (SELECT ${OPTION_COLS} FROM dpg_catalog.public_option o WHERE o.sku_id = ANY(ARRAY(SELECT sku_id FROM pg))),
      cx AS (SELECT
        (SELECT coalesce(jsonb_agg(jsonb_build_object('sku_id', f.sku_id::text, 'attribute_key', f.attribute_key, 'value_label', f.value_label) ORDER BY f.ordinality), '[]'::jsonb)
          FROM ${pageFacts} WHERE f.sku_id = ANY(ARRAY(SELECT sku_id FROM pt))) AS ctx_facts,
        (SELECT coalesce(jsonb_agg(to_jsonb(x) || jsonb_build_object('sku_id', x.sku_id::text) ORDER BY x.ordinality), '[]'::jsonb)
          FROM dpg_catalog.read_public_option_extras(ARRAY(SELECT sku_id FROM pt)) WITH ORDINALITY x) AS ctx_extras)${defs}
      SELECT ${OPTION_COLS}, summary.total_cards, CASE WHEN ${first} THEN cx.ctx_facts END AS ctx_facts,
        CASE WHEN ${first} THEN cx.ctx_extras END AS ctx_extras,
        CASE WHEN ${first} THEN st.price_lo END AS price_lo, CASE WHEN ${first} THEN st.price_hi END AS price_hi,
        CASE WHEN ${first} THEN st.type_counts END AS type_counts,
        CASE WHEN ${first} THEN st.brand_counts END AS brand_counts${withDefs ? `, CASE WHEN ${first} THEN defs.facet_defs END AS facet_defs` : ''}
      FROM summary CROSS JOIN cx CROSS JOIN st${withDefs ? ' CROSS JOIN defs' : ''}
      LEFT JOIN pg ON true LEFT JOIN po o ON o.sku_id = pg.sku_id
      ORDER BY pg.rn`, args).catch(e => { throw /read_public_(facets|option_extras)/.test(String(e?.message)) ? new Error('CATALOGUE_DATA_UNAVAILABLE') : e })
    const head = rows[0]
    const real = rows.filter(r => r.sku_id !== null)
    const total = head?.total_cards ?? 0
    const range = { lo: head?.price_lo ?? null, hi: head?.price_hi ?? null }
    return {
      typeCounts: Object.fromEntries(Object.entries(head?.type_counts ?? {}).map(([k, n]) => [k, Number(n)])),
      brandCounts: Object.fromEntries(Object.entries(head?.brand_counts ?? {}).map(([k, n]) => [k, Number(n)])),
      // The context always rides on the first row now; the separate read stays only as a guard should a row ever arrive without it.
      cards: toCards(real, head?.ctx_facts && head?.ctx_extras ? buildCtx(head.ctx_facts, head.ctx_extras) : await loadCtx(q, real)), total, page, pageSize: PAGE_SIZE,
      facets: (head?.facet_defs ?? []).map(f => ({ key: f.attribute_key, label: f.label_vi, unit: f.unit, kind: f.value_type, values: f.values })),
      priceRange: range?.lo && range.hi ? { min: Number(range.lo), max: Number(range.hi) } : null,
    }
  })
}

/** Featured/representative cards for Home rails: priced, delivered image, ordered by discount then id. */
export async function featured(env: Env, type: string | null, brand: string | null, limit = 12): Promise<Card[]> {
  const types = type ? typesFor(type) : null
  if (type && !types) throw new Error('INVALID_TYPE')
  return withCatalogue(env, async q => {
    const rows = await q<Row>(`
      WITH r AS (
        SELECT DISTINCT ON (o.product_id) o.sku_id, o.product_id, o.price,
          CASE WHEN o.list_price > o.price THEN (o.list_price - o.price) / o.list_price ELSE 0 END AS disc
        FROM dpg_catalog.public_option o
        WHERE o.market = 'VN' AND o.price > 0 AND o.image_url IS NOT NULL AND o.image_state IN ('delivered','live_cdn')
          AND ($1::text[] IS NULL OR o.type48 = ANY($1::text[])) AND ($2::text IS NULL OR o.brand = $2)
        ORDER BY o.product_id, o.price ASC, o.sku_id
      ), pg AS MATERIALIZED (SELECT * FROM r ORDER BY disc DESC, product_id LIMIT $3),
      -- Probed by id (InitPlan array, #696): a join to the view would scan all of it a second time.
      po AS MATERIALIZED (SELECT ${OPTION_COLS} FROM dpg_catalog.public_option o WHERE o.sku_id = ANY(ARRAY(SELECT sku_id FROM pg)))
      SELECT o.* FROM pg JOIN po o ON o.sku_id = pg.sku_id ORDER BY pg.disc DESC, pg.product_id`,
      [types, brand, limit])
    return toCards(rows, await loadCtx(q, rows))
  })
}

/** Read-only public projection of the selected CA option (public_option view): identity, money basis and the independent buy/quote/index flags. */
export interface Projection { display: boolean; brand: string; market: string; productId: string; skuId: string; code: string; price: number | null; listPrice: number | null; salePrice: number | null; priceBasis: string | null; canBuy: boolean; canQuote: boolean; canIndex: boolean }
/** One verified sibling variant, complete enough to show its PDP without another request (#696 UAT correction). Everything comes from the read that built the page: no extra DB call. */
export interface VariantEntry { projection: Projection; option: Detail['option']; specs: Detail['specs']; media: Detail['media']; content: Detail['content']; voucherTerms: Detail['voucherTerms'] }
export interface VariantSnapshot { productId: string; items: Record<string, VariantEntry> }
/** Upper bound of the JSON the snapshot may add to a PDP response; siblings beyond it are simply not included and fall back to the on-demand path. */
export const VARIANT_SNAPSHOT_MAX = 120_000
export interface Detail { projection: Projection; option: Card['options'][number] & { name: string; brand: string; type: string; productId: string }; variants: Card['options']; specs: { label: string; value: string }[]; related: Card[]
  media: { url: string; role: string; kind: string | null; order?: number | null }[]; content: { short: string; longHtml: string; highlights: string[]; source: 'approved' | 'legacy' } | null
  voucherTerms: { stacking: string | null; appliesTo: string | null } | null }
/** Exact public options of one normalised code. Uses read_public_code_matches (code-first, #670 latency) when the schema has it, else the view. */
// The schema probe normally arrives with the identity batch (features.codeMatchesFn); this is the fallback for a sequential identity check.
const CODE_MATCH_FN = `SELECT sku_id, product_id FROM dpg_catalog.read_public_code_matches($1)`
const CODE_MATCH_VIEW = `
      SELECT DISTINCT sku_id, product_id FROM dpg_catalog.public_code_lookup WHERE market = 'VN' AND code_key = $1 ORDER BY sku_id LIMIT 12`
async function codeMatchSql(q: Q): Promise<string> {
  if (features.codeMatchesFn === undefined) features.codeMatchesFn = (await q<{ ok: boolean }>(`SELECT to_regprocedure('dpg_catalog.read_public_code_matches(text)') IS NOT NULL AS ok`))[0]?.ok === true
  return features.codeMatchesFn ? CODE_MATCH_FN : CODE_MATCH_VIEW
}
async function codeMatches(q: Q, code: string): Promise<{ sku_id: string; product_id: string }[]> {
  return q<{ sku_id: string; product_id: string }>(await codeMatchSql(q), [code])
}

// ---- PDP speculation (#696/#714): one round trip for the common case -------------------------------------------------------------------
// Every statement derives the same match in SQL (`pick`: the only match, or the explicitly chosen ?sku among several) inside the request's
// REPEATABLE READ snapshot, so all of them see the same data. The JS flow below stays the authority: speculative results are used only when it
// resolves to exactly that match; otherwise the original sequential reads run. A SAVEPOINT keeps a failed speculation from aborting the request.
const pickCte = (codeSql: string) => `m AS (${codeSql.replace(/\$1/g, '$1::text')}),
  pick AS (SELECT sku_id::bigint AS sku_id, product_id::bigint AS product_id FROM m WHERE (SELECT count(*) FROM m) = 1 OR m.sku_id::text = $2::text),
  one AS (SELECT * FROM pick WHERE (SELECT count(*) FROM pick) = 1)`
/* One read per expensive source (#714). Within the speculative batch every statement sees the previous ones' transaction-local settings, so the code
   lookup, the variant graph and the display projection each run once; later statements read the ids they produced (no repeated function scans). */
const setting = (k: string) => `nullif(current_setting('dpg.${k}', true), '')`
// As an InitPlan array: the planner keeps the view's per-id index path (a coalesce() around the array made the same read ~40x slower on TEST).
const idList = (k: string) => `ARRAY(SELECT unnest(string_to_array(${setting(k)}, ',')::bigint[]))`
const ONE_FROM_SETTINGS = `one AS (SELECT ${setting('spec_sku')}::bigint AS sku_id, ${setting('spec_product')}::bigint AS product_id WHERE ${setting('spec_sku')} IS NOT NULL)`
const productOptions = `po AS (SELECT o.sku_id, o.type48 FROM dpg_catalog.public_option o WHERE o.product_id = (SELECT product_id FROM one) AND o.market = 'VN')`
const DISPLAY_COLS = `d.sku_id, d.product_id, d.brand, d.market, d.mfr_code, d.name, d.type48, d.option_label, NULL::numeric AS price, NULL::numeric AS list_price, false AS can_buy, false AS can_quote, d.image_url, d.image_state, true AS display`
// Every row of the page by id/type: product options, listable cross-product siblings, information-only siblings (ids recorded by the display read).
const pageRows = `${ONE_FROM_SETTINGS}, ${productOptions},
  ls AS (SELECT o.sku_id, o.type48 FROM unnest(${idList('spec_ls')}, string_to_array(${setting('spec_ls_types')}, ',')) AS o(sku_id, type48)),
  ds AS (SELECT o.sku_id, o.type48 FROM unnest(${idList('spec_ds')}, string_to_array(${setting('spec_ds_types')}, ',')) AS o(sku_id, type48)),
  ar AS (SELECT sku_id, type48 FROM po UNION SELECT sku_id, type48 FROM ls UNION SELECT sku_id, type48 FROM ds)`
type FactRow = { sku_id: string; attribute_key: string; value_label: string }
type ExtraRow = { sku_id: string; kind: string; key: string | null; label: string | null; value: string | null; value_type: string | null; unit: string | null; display_order: number | null; url: string | null; role: string | null; rights: string | null }
interface Speculation { pick: { sku_id: string; product_id: string } | null; matches: { sku_id: string; product_id: string }[]; rows: Row[]; siblings: { sibling_sku_id: string }[]
  extra: string[]; listed: Row[]; display: Row[]; covered: number; ctx: Ctx; specRows: { attribute_key: string; label_vi: string; value_label: string }[] }
/**
 * PDP reads for the likely selection in ONE round trip, under a savepoint (#714). Same SQL sources as the sequential path in detail(); on any error the
 * savepoint is rolled back and null returned, and detail() reads sequentially as before. Its results are used only where they match what detail() decides.
 */
export async function speculateDetail(q: Q, code: string, pickSku: string | null): Promise<Speculation | null> {
  const codeSql = await codeMatchSql(q)
  const w = pickCte(codeSql), args = [code, pickSku]
  try {
    const [, picked, rows, listed, display, covered, facts, extras, specRows] = await Promise.all([
      q(`SAVEPOINT dpg_spec`),
      // The code lookup (all matches, in read order), the pick, the variant graph and the cross-product siblings, each read once; recorded for the statements below.
      q<{ matches: string | null; sku_id: string | null; product_id: string | null; sibs: string | null; ex: string | null }>(`WITH ${w}, ${productOptions},
        v AS MATERIALIZED (SELECT DISTINCT v.sibling_sku_id::bigint AS id FROM dpg_catalog.read_public_variants(ARRAY(SELECT sku_id FROM one)) v),
        ex AS (SELECT id FROM v WHERE id NOT IN (SELECT sku_id FROM po)),
        out AS MATERIALIZED (SELECT (SELECT string_agg(sku_id::text || ':' || product_id::text, ',') FROM m) AS matches, (SELECT sku_id::text FROM one) AS sku_id, (SELECT product_id::text FROM one) AS product_id,
          (SELECT string_agg(id::text, ',' ORDER BY id) FROM v) AS sibs, (SELECT string_agg(id::text, ',' ORDER BY id) FROM ex) AS ex)
        SELECT out.*, set_config('dpg.spec_sku', coalesce(out.sku_id, ''), true) AS s1, set_config('dpg.spec_product', coalesce(out.product_id, ''), true) AS s2,
          set_config('dpg.spec_ex', coalesce(out.ex, ''), true) AS s3, set_config('dpg.spec_ds', '', true) AS s4, set_config('dpg.spec_ds_types', '', true) AS s5,
          set_config('dpg.spec_ls', '', true) AS s6, set_config('dpg.spec_ls_types', '', true) AS s7, set_config('dpg.spec_dx', '', true) AS s8 FROM out`, args),
      q<Row>(`WITH ${ONE_FROM_SETTINGS} SELECT ${OPTION_COLS}, o.sku_id = (SELECT sku_id FROM one) AS selected FROM dpg_catalog.public_option o
        WHERE o.product_id = (SELECT product_id FROM one) AND o.market = 'VN' ORDER BY o.mfr_code, o.sku_id`),
      // Listable cross-product siblings, read once (the view is costly per id); their ids/types are recorded for the display and context reads.
      q<Row>(`WITH l AS MATERIALIZED (SELECT ${OPTION_COLS} FROM dpg_catalog.public_option o WHERE o.sku_id = ANY(${idList('spec_ex')}) AND o.market = 'VN'),
        rec AS MATERIALIZED (SELECT set_config('dpg.spec_ls', coalesce((SELECT string_agg(sku_id::text, ',' ORDER BY sku_id) FROM l), ''), true) AS a,
          set_config('dpg.spec_ls_types', coalesce((SELECT string_agg(type48, ',' ORDER BY sku_id) FROM l), ''), true) AS b,
          set_config('dpg.spec_dx', coalesce((SELECT string_agg(x::text, ',' ORDER BY x) FROM unnest(${idList('spec_ex')}) AS x WHERE x NOT IN (SELECT sku_id FROM l)), ''), true) AS c)
        SELECT l.* FROM rec, l ORDER BY l.mfr_code, l.sku_id`),
      // The display projection (a costly view) is read once and only when some cross-product sibling is not listable; same input as the sequential read.
      q<Row>(`WITH d AS MATERIALIZED (SELECT ${DISPLAY_COLS} FROM dpg_catalog.read_public_display(NULL, ${idList('spec_ex')}) d WHERE ${setting('spec_dx')} IS NOT NULL),
        ls AS (SELECT unnest(${idList('spec_ls')}) AS sku_id),
        rec AS MATERIALIZED (SELECT set_config('dpg.spec_ds', coalesce((SELECT string_agg(sku_id::text, ',' ORDER BY sku_id) FROM d WHERE sku_id NOT IN (SELECT sku_id FROM ls)), ''), true) AS a,
          set_config('dpg.spec_ds_types', coalesce((SELECT string_agg(type48, ',' ORDER BY sku_id) FROM d WHERE sku_id NOT IN (SELECT sku_id FROM ls)), ''), true) AS b)
        SELECT d.* FROM rec, d`),
      q<{ n: number }>(`WITH ${pageRows} SELECT count(*)::int AS n FROM ar`),
      // Context for every row of the page, read only when they fit the original 100-option bound.
      q<FactRow>(`WITH ${pageRows}
        SELECT sku_id, attribute_key, value_label FROM dpg_catalog.read_public_facets(ARRAY(SELECT DISTINCT type48 FROM ar)) WHERE sku_id = ANY(ARRAY(SELECT sku_id FROM ar)) AND (SELECT count(*) FROM ar) <= 100`),
      q<ExtraRow>(`WITH ${pageRows} SELECT * FROM dpg_catalog.read_public_option_extras(ARRAY(SELECT sku_id FROM ar)) WHERE (SELECT count(*) FROM ar) <= 100`),
      q<{ attribute_key: string; label_vi: string; value_label: string }>(`WITH ${ONE_FROM_SETTINGS}, sel AS (SELECT o.sku_id, o.type48 FROM dpg_catalog.public_option o WHERE o.sku_id = (SELECT sku_id FROM one))
        SELECT attribute_key, label_vi, value_label FROM dpg_catalog.read_public_facets(ARRAY(SELECT type48 FROM sel)) WHERE sku_id = (SELECT sku_id FROM sel) ORDER BY attribute_key`),
    ])
    const pk = picked[0]
    const split = (v: string | null | undefined) => (v ? v.split(',') : [])
    const matches = split(pk?.matches).map(x => { const [sku_id, product_id] = x.split(':'); return { sku_id, product_id } })
    return { matches, pick: pk?.sku_id && pk.product_id ? { sku_id: pk.sku_id, product_id: pk.product_id } : null, rows,
      siblings: split(pk?.sibs).map(id => ({ sibling_sku_id: id })), extra: split(pk?.ex), listed, display, covered: Number(covered[0]?.n ?? 0), ctx: buildCtx(facts, extras), specRows }
  } catch (e) {
    console.error(JSON.stringify({ event: 'PDP_SPECULATION_FALLBACK', message: String((e as Error)?.message ?? e).slice(0, 120) }))
    await q(`ROLLBACK TO SAVEPOINT dpg_spec`)
    return null
  }
}
const relatedPrice = `CASE WHEN sel.price > 0 AND sel.price = trunc(sel.price) AND sel.price <= 9007199254740991 THEN sel.price ELSE 0 END`
/** Related cards for the speculated selection, on their own connection from the start of the request (same SQL as relatedCards). */
async function speculateRelated(env: Env, code: string, pickSku: string | null): Promise<{ basis: { type48: string; product_id: string; p: string } | null; cards: Card[] }> {
  return withCatalogue(env, async q => {
    const w = pickCte(await codeMatchSql(q)), args = [code, pickSku]
    // The type scan runs once: its four picks are recorded (in order) for the row and context reads in the same round trip.
    // The ids are read through an InitPlan array (an index probe on the view); a join to the view would scan all of it (~1.8 s on TEST).
    const relIds = idList('rel_ids')
    const ids = `ids AS (SELECT u.id::bigint AS sku_id, u.ord FROM unnest(string_to_array(${setting('rel_ids')}, ',')) WITH ORDINALITY AS u(id, ord))`
    const [basis, rows, facts, extras] = await Promise.all([
      q<{ type48: string | null; product_id: string | null; p: string | null }>(`WITH ${w}, sel AS (SELECT o.type48, o.product_id, o.price FROM dpg_catalog.public_option o WHERE o.sku_id = (SELECT sku_id FROM one)),
        r AS (
          SELECT DISTINCT ON (o.product_id) o.sku_id, o.product_id, o.price
          FROM dpg_catalog.public_option o
          WHERE o.market = 'VN' AND o.type48 = (SELECT type48 FROM sel) AND o.product_id <> (SELECT product_id FROM sel) AND o.price > 0 AND o.image_url IS NOT NULL AND o.image_state IN ('delivered','live_cdn')
          ORDER BY o.product_id, o.price ASC, o.sku_id
        ), pg AS (SELECT * FROM r ORDER BY abs(price - (SELECT ${relatedPrice} FROM sel)), product_id LIMIT 4),
        out AS MATERIALIZED (SELECT (SELECT type48 FROM sel) AS type48, (SELECT product_id::text FROM sel) AS product_id, (SELECT (${relatedPrice})::text FROM sel) AS p,
          (SELECT string_agg(sku_id::text, ',' ORDER BY abs(price - (SELECT ${relatedPrice} FROM sel)), product_id) FROM pg) AS rel)
        SELECT type48, product_id, p, set_config('dpg.rel_ids', coalesce(rel, ''), true) AS s FROM out`, args),
      q<Row>(`SELECT ${OPTION_COLS} FROM dpg_catalog.public_option o WHERE o.sku_id = ANY(${relIds}) ORDER BY array_position(${relIds}, o.sku_id)`),
      q<FactRow>(`WITH rt AS MATERIALIZED (SELECT o.sku_id, o.type48 FROM dpg_catalog.public_option o WHERE o.sku_id = ANY(${relIds}))
        SELECT sku_id, attribute_key, value_label FROM dpg_catalog.read_public_facets(ARRAY(SELECT DISTINCT type48 FROM rt)) WHERE sku_id = ANY(ARRAY(SELECT sku_id FROM rt))`),
      q<ExtraRow>(`WITH ${ids} SELECT * FROM dpg_catalog.read_public_option_extras(ARRAY(SELECT sku_id FROM ids ORDER BY ord))`),
    ])
    const b = basis[0]
    return { basis: b?.type48 && b.product_id && b.p !== null ? { type48: b.type48, product_id: b.product_id, p: b.p } : null, cards: toCards(rows, buildCtx(facts, extras)) }
  })
}

/** Up to four related priced cards of the same type, nearest in price (own read-only transaction). */
async function relatedCards(env: Env, type48: string, productId: string, price: number): Promise<Card[]> {
  return withCatalogue(env, async q => {
    const relRows = await q<Row>(`
      WITH r AS (
        SELECT DISTINCT ON (o.product_id) o.sku_id, o.product_id, o.price
        FROM dpg_catalog.public_option o
        WHERE o.market = 'VN' AND o.type48 = $1 AND o.product_id <> $2 AND o.price > 0 AND o.image_url IS NOT NULL AND o.image_state IN ('delivered','live_cdn')
        ORDER BY o.product_id, o.price ASC, o.sku_id
      ), pg AS MATERIALIZED (SELECT * FROM r ORDER BY abs(price - $3::numeric), product_id LIMIT 4),
      po AS MATERIALIZED (SELECT ${OPTION_COLS} FROM dpg_catalog.public_option o WHERE o.sku_id = ANY(ARRAY(SELECT sku_id FROM pg)))
      SELECT o.* FROM pg JOIN po o ON o.sku_id = pg.sku_id ORDER BY abs(pg.price - $3::numeric), pg.product_id`,
      [type48, productId, price])
    return toCards(relRows, await loadCtx(q, relRows))
  })
}

/** Canonical variant order: manufacturer code (numbers compared as numbers), then SKU id. Never depends on which option is selected. */
export const variantOrder = (a: { mfr_code: string; sku_id: string | number }, b: { mfr_code: string; sku_id: string | number }) =>
  String(a.mfr_code).localeCompare(String(b.mfr_code), 'en', { numeric: true, sensitivity: 'base' }) || Number(a.sku_id) - Number(b.sku_id)

/**
 * `deferRelated` (#696 round 2): the core (identity, SKU, price, media, availability, variants, specs, content) resolves without waiting for the related cards;
 * they arrive on `related` (null when their read failed) and `detail.related` is empty. The related read still starts together with the main read on its own
 * connection, so the connection count and the SQL are the same as before.
 */
export async function detail(env: Env, rawCode: string, pickSku?: string | null, opts: { deferRelated?: boolean } = {}): Promise<{ status: 'ok'; detail: Detail; /** The manufacturer code is shared by several products and `?sku` chose this one (identity-bearing query, R04 canonical). */ shared?: boolean; related?: Promise<Card[] | null>; variantSnapshot?: VariantSnapshot } | { status: 'ambiguous'; choices: Card[] } | { status: 'missing' }> {
  const code = rawCode.toUpperCase().replace(/\s+/g, '')
  if (!code || code.length > 120 || /\p{Cc}/u.test(code)) return { status: 'missing' }
  const pickSku_ = pickSku && /^\d{1,18}$/.test(pickSku) ? pickSku : null
  // Related cards for the likely selection start now on their own connection (parallel to the main read; a failure leaves no related cards).
  // Optional: not started while the isolate is overloaded (#696 stability) — the PDP then simply has no related cards, as after a failed read.
  const relatedSpec = optionalRead('pdp-related', null, () => speculateRelated(env, code, pickSku_)).catch(e => { console.error(JSON.stringify({ event: 'RELATED_UNAVAILABLE', message: String((e as Error).message).slice(0, 120) })); return null })
  void afterResponse(() => relatedSpec) // kept alive even when the page returns early (missing, ambiguous)
  return withCatalogue(env, async q => {
    let displayRows: Row[] = []
    const spec = await speculateDetail(q, code, pickSku_)
    const matches = spec ? [...spec.matches] : await codeMatches(q, code)
    if (!matches.length) {
      // Not publicly listable: information-only PDP when the legacy identity is verified (read_public_display). Never a price, never a purchase/quote claim.
      const shown = await q<Row>(`SELECT d.sku_id, d.product_id, d.brand, d.market, d.mfr_code, d.name, d.type48, d.option_label, NULL::numeric AS price, NULL::numeric AS list_price, false AS can_buy, false AS can_quote, d.image_url, d.image_state, true AS display FROM dpg_catalog.read_public_display($1, NULL) d`, [code])
        .catch(e => { console.error(JSON.stringify({ event: 'DISPLAY_UNAVAILABLE', message: String((e as Error).message).slice(0, 120) })); return [] as Row[] })
      if (!shown.length) return { status: 'missing' } as const
      const pickedDisplay = shown.length > 1 && pickSku && /^\d{1,18}$/.test(pickSku) ? shown.find(r => String(r.sku_id) === pickSku) : undefined
      if (shown.length > 1 && !pickedDisplay) return { status: 'ambiguous', choices: toCards(shown, await loadCtx(q, shown)) } as const
      matches.push({ sku_id: String((pickedDisplay ?? shown[0]).sku_id), product_id: String((pickedDisplay ?? shown[0]).product_id) })
      displayRows = [pickedDisplay ?? shown[0]]
    }
    // Ambiguous code: only an explicit choice among the listed matches resolves it (never a silent pick).
    const picked = matches.length > 1 && pickSku && /^\d{1,18}$/.test(pickSku) ? matches.find(m => String(m.sku_id) === pickSku) : undefined
    if (picked) matches.splice(0, matches.length, picked)
    if (matches.length > 1) {
      const rows = await q<Row>(`SELECT ${OPTION_COLS} FROM dpg_catalog.public_option o WHERE o.sku_id = ANY($1::bigint[]) AND o.market = 'VN' ORDER BY o.sku_id`, [matches.map(m => m.sku_id)])
      return { status: 'ambiguous', choices: toCards(rows, await loadCtx(q, rows)) } as const
    }
    // The speculation holds exactly this match: its option rows, siblings, context and specs are used as read (same SQL, same snapshot).
    const useSpec = !!spec && !displayRows.length && spec.pick?.sku_id === String(matches[0].sku_id) && spec.pick.product_id === String(matches[0].product_id)
    // The option rows and the sibling ids depend only on the resolved match: issued together, one round trip.
    const rowsP: Promise<Row[]> = useSpec ? Promise.resolve(spec!.rows) : displayRows.length
      ? Promise.resolve(displayRows.map(r => ({ ...r, selected: true })))
      : q<Row>(`
      SELECT ${OPTION_COLS}, o.sku_id = $1 AS selected FROM dpg_catalog.public_option o
      WHERE o.product_id = $2 AND o.market = 'VN' ORDER BY o.mfr_code, o.sku_id`, [matches[0].sku_id, matches[0].product_id])
    // Verified cross-Product siblings (legacy variant groups evidenced as configuration_of relations): same public SKU rows, own price/image/specs.
    const siblingsP = useSpec ? Promise.resolve(spec!.siblings) : q<{ sibling_sku_id: string }>(`SELECT DISTINCT sibling_sku_id FROM dpg_catalog.read_public_variants($1::bigint[])`, [[matches[0].sku_id]])
      .catch(e => { console.error(JSON.stringify({ event: 'VARIANTS_UNAVAILABLE', message: String((e as Error).message).slice(0, 120) })); return [] as { sibling_sku_id: string }[] })
    const [rows, siblings] = await Promise.all([rowsP, siblingsP])
    const known = new Set(rows.map(r => String(r.sku_id)))
    const extra = siblings.map(x => String(x.sibling_sku_id)).filter(id => !known.has(id))
    const sameExtra = useSpec && extra.length === spec!.extra.length && extra.every(id => spec!.extra.includes(id))
    if (extra.length) {
      // Listable siblings and the information-only ones are read together (one round trip); a sibling that is listable never also appears as display-only.
      const [listed, displayAll] = sameExtra ? [spec!.listed, spec!.display] : await Promise.all([
        q<Row>(`SELECT ${OPTION_COLS} FROM dpg_catalog.public_option o WHERE o.sku_id = ANY($1::bigint[]) AND o.market = 'VN' ORDER BY o.mfr_code, o.sku_id`, [extra]),
        q<Row>(`SELECT d.sku_id, d.product_id, d.brand, d.market, d.mfr_code, d.name, d.type48, d.option_label, NULL::numeric AS price, NULL::numeric AS list_price, false AS can_buy, false AS can_quote, d.image_url, d.image_state, true AS display FROM dpg_catalog.read_public_display(NULL, $1::bigint[]) d`, [extra]),
      ])
      rows.push(...listed)
      const listedIds = new Set(listed.map(r => String(r.sku_id)))
      rows.push(...displayAll.filter(r => !listedIds.has(String(r.sku_id))))
    }
    // The variant list must not move when another option is picked (the page reloads for each SKU): one canonical order, independent of the selection.
    rows.sort(variantOrder)
    const sel = rows.find(r => r.selected) ?? rows[0]
    // Related cards are not needed for the first paint of the selected option: they are read on their own connection in parallel (#670 latency),
    // and a failure there leaves the PDP intact with no related cards.
    const relatedP = relatedSpec.then(r => {
      const b = r?.basis
      if (useSpec && r && b && b.type48 === sel.type48 && String(b.product_id) === String(sel.product_id) && Number(b.p) === (money(sel.price) ?? 0)) return r.cards
      // A second (non-speculated) related read is optional too: skipped while overloaded or when the speculative read was itself deferred/failed.
      if (r === null || dbOverloaded()) return null
      return relatedCards(env, sel.type48, String(sel.product_id), money(sel.price) ?? 0)
    }).catch(e => { console.error(JSON.stringify({ event: 'RELATED_UNAVAILABLE', message: String((e as Error).message).slice(0, 120) })); return null as Card[] | null })
    if (opts.deferRelated) void afterResponse(() => relatedP)
    // Context: the speculated product options are already loaded; only rows it does not cover (cross-product siblings) are read now.
    let ctx: Ctx
    // The speculated context covers exactly the page's rows (same ids) and the original 100-row bound; anything else reads it as before.
    if ((!extra.length || sameExtra) && useSpec && rows.length <= 100 && spec!.covered === rows.length) ctx = spec!.ctx
    else ctx = await loadCtx(q, rows)
    const main = toOption(sel, ctx)
    const ex = ctx.extras.get(String(sel.sku_id))
    let specs: { label: string; value: string }[]
    if (ex && ex.attributes.length) {
      specs = ex.attributes.map(a => ({ label: a.label, value: a.value }))
    } else {
      const specRows = useSpec && String(sel.sku_id) === spec!.pick!.sku_id ? spec!.specRows : await q<{ attribute_key: string; label_vi: string; value_label: string }>(
        `SELECT attribute_key, label_vi, value_label FROM dpg_catalog.read_public_facets($1::text[]) WHERE sku_id = $2::bigint ORDER BY attribute_key`,
        [[sel.type48], sel.sku_id]).catch(() => { throw new Error('CATALOGUE_DATA_UNAVAILABLE') })
      const grouped = new Map<string, { label: string; values: string[] }>()
      for (const r of specRows) {
        const g = grouped.get(r.attribute_key) ?? { label: r.label_vi, values: [] }
        if (r.value_label && !g.values.includes(r.value_label)) g.values.push(r.value_label)
        grouped.set(r.attribute_key, g)
      }
      specs = [...grouped.values()].filter(g => g.values.length).map(g => ({ label: g.label, value: g.values.join(', ') }))
    }
    const projectionOf = (r: Row): Projection => ({ display: !!r.display, brand: r.brand, market: String(r.market ?? 'VN'), productId: String(r.product_id), skuId: String(r.sku_id), code: r.mfr_code, price: money(r.price), listPrice: money(r.list_price), salePrice: money(r.sale_price), priceBasis: r.price_basis ?? null, canBuy: !!r.can_buy, canQuote: !!r.can_quote, canIndex: !!r.can_index })
    const contentOf = (e: typeof ex) => e?.content ? { short: e.content.short, longHtml: e.content.source === 'legacy' ? legacyHtml(e.content.long) : renderContent(e.content.long), highlights: e.content.highlights, source: e.content.source } : null
    const media = (ex?.media ?? []).filter(m => m.url !== main.photo)
    const content = contentOf(ex)
    const voucherTerms = main.voucher ? ex?.voucherTerms ?? null : null
    // Variant snapshot (#696 UAT correction): the page's own read already holds every sibling's options and extras (same snapshot, same freshness), so the siblings' PDP data is
    // assembled from it, once per product, with no extra DB call. A sibling whose specification would need another read (no attributes in its extras), and any sibling past the
    // size bound, is left out and keeps the on-demand path, so a swap can never show data that was not verified for that exact SKU.
    let variantSnapshot: VariantSnapshot | undefined
    if (opts.deferRelated && rows.length > 1) {
      const items: Record<string, VariantEntry> = {}
      let bytes = 0
      for (const r of rows) {
        if (String(r.sku_id) === String(sel.sku_id)) continue
        const e = ctx.extras.get(String(r.sku_id))
        if (!e || !e.attributes.length) continue
        const o = toOption(r, ctx)
        const entry: VariantEntry = { projection: projectionOf(r), option: { ...o, name: r.name, brand: r.brand, type: r.type48, productId: String(r.product_id) }, specs: e.attributes.map(a => ({ label: a.label, value: a.value })),
          media: (e.media ?? []).filter(m => m.url !== o.photo), content: contentOf(e), voucherTerms: o.voucher ? e.voucherTerms ?? null : null }
        const size = JSON.stringify(entry).length
        if (bytes + size > VARIANT_SNAPSHOT_MAX) break
        bytes += size
        items[String(r.mfr_code)] = entry
      }
      if (Object.keys(items).length) variantSnapshot = { productId: String(sel.product_id), items }
    }
    const related = opts.deferRelated ? [] : (await relatedP) ?? []
    return { status: 'ok', ...(picked ? { shared: true } : {}), ...(opts.deferRelated ? { related: relatedP, variantSnapshot } : {}), detail: { projection: projectionOf(sel), option: { ...main, name: sel.name, brand: sel.brand, type: sel.type48, productId: String(sel.product_id) }, variants: rows.map(r => toOption(r, ctx)), specs, related, media, content, voucherTerms } } as const
  })
}

const FOLD_FROM = 'àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ'
const FOLD_TO = 'aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd'
export const foldText = (t: string) => t.toLowerCase().normalize('NFC').replace(/./gu, ch => { const i = FOLD_FROM.indexOf(ch); return i >= 0 ? FOLD_TO[i] : ch })

export interface SearchItem { sku: string; name: string; brand: string; price: number | null; old: number | null; type: string; series: null; image: string | null }
// #771 Search Focus: the folded-name match is a regular expression on lower(name). A token character that folding produces (a e i o u y d)
// becomes the class of every character folding maps to it, so `lower(name) ~ pattern(token)` holds exactly when
// `translate(lower(name), FOLD_FROM, FOLD_TO) LIKE %token%` does. #771 B+: the pattern is built inside dpg_catalog.read_public_search with the
// same rules (never taken from the caller); foldPattern stays as the executable specification of that builder (tests/search-771).
const FOLD_CLASS: Record<string, string> = {}
for (let i = 0; i < FOLD_TO.length; i++) FOLD_CLASS[FOLD_TO[i]] = (FOLD_CLASS[FOLD_TO[i]] ?? FOLD_TO[i]) + FOLD_FROM[i]
/** Regular expression for one folded token: ASCII letters/digits literal (fold targets as classes), ASCII punctuation escaped, others bracketed. */
export const foldPattern = (token: string) => [...token].map(ch => FOLD_CLASS[ch] ? `[${FOLD_CLASS[ch]}]` : /^[a-z0-9]$/.test(ch) ? ch : ch.charCodeAt(0) < 128 ? '\\' + ch : `[${ch}]`).join('')
/**
 * #771 B+ Lean Search activation, per data source. The candidate-first read needs dpg_catalog.read_public_search, which exists only after
 * the `search-function` step of the plan for that database is applied: TEST `test-search-candidates`, Production `prod-search-candidates`.
 * Order: apply the function -> verify the runtime role -> deploy the Worker that reads it. The Production Worker of this code can only be
 * published as the `worker` step of `prod-search-candidates`, which the release gate refuses until `search-function` is applied in
 * Production. Rollback: the previous Worker (or this switch set back to false, published) -> then DROP FUNCTION. No error falls back from
 * one read to the other: a failing read fails, as before. Any other data source keeps the Search Focus read.
 */
export const SEARCH_CANDIDATES = { onTest: true, onProduction: true } // #771 B+ (R05): TEST activated after plan test-search-candidates; Production with plan prod-search-candidates
export const searchRead = (env: Pick<Env, 'DATA_SOURCE'>): 'candidates' | 'views' =>
  (env.DATA_SOURCE === 'test' && SEARCH_CANDIDATES.onTest) || (env.DATA_SOURCE === 'production' && SEARCH_CANDIDATES.onProduction) ? 'candidates' : 'views'
/** Search rows: exact SKU identity for code hits (exact first), the cheapest VN option for name hits; same rows and order from either read. */
function searchRows(q: Q, s: string, limit: number, read: 'candidates' | 'views'): Promise<(Row & { exact: boolean })[]> {
  const tokens = foldText(s).split(/\s+/).filter(Boolean).slice(0, 6)
  const key = s.toUpperCase().replace(/\s+/g, '')
  // #771 B+: one call of the candidate-first read function (candidates on the base tables, public_option decides what is public, probed by id;
  // SECURITY DEFINER, EXECUTE for the public reader only, public_option fields only). The name pattern is built inside it (see foldPattern).
  if (read === 'candidates') return q<Row & { exact: boolean }>(`
      SELECT s.sku_id, s.product_id, s.brand, s.mfr_code, s.name, s.type48, s.option_label, s.price, s.list_price, s.can_buy, s.can_quote, s.image_url,
        s.image_state, s.market, s.sale_price, s.price_basis, s.can_index, s.exact
      FROM dpg_catalog.read_public_search($1::text, $2::text[], $3::integer) WITH ORDINALITY s ORDER BY s.ordinality`, [key, tokens, limit])
  const names = tokens.map(foldPattern)
  const keyLike = key.replace(/[%_\\]/g, m => '\\' + m) + '%'
  // Search Focus read (default, and the compatible read wherever the function is absent or not activated). Code and name are matched in ONE
  // scan of the code lookup (it carries the option's product-level name; every public option has a code row, and an option without one has no
  // PDP route either). The former separate scans of public_card and public_code_lookup cost ~40% more on TEST.
  return q<Row & { exact: boolean }>(`
      WITH l AS MATERIALIZED (
        SELECT l.sku_id, l.product_id, l.code_key, (l.market = 'VN' AND l.code_key LIKE $4 ESCAPE '\\') AS code_hit, lower(l.name) ~ ALL($1::text[]) AS name_hit
        FROM dpg_catalog.public_code_lookup l
        WHERE (l.market = 'VN' AND l.code_key LIKE $4 ESCAPE '\\') OR lower(l.name) ~ ALL($1::text[])
      ), code_hits AS MATERIALIZED (
        SELECT sku_id, product_id, bool_or(code_key = $2) AS exact FROM l WHERE code_hit
        GROUP BY sku_id, product_id ORDER BY bool_or(code_key = $2) DESC, sku_id LIMIT 60
      ), name_hits AS MATERIALIZED (
        SELECT DISTINCT product_id FROM l WHERE name_hit AND product_id NOT IN (SELECT product_id FROM code_hits) ORDER BY product_id LIMIT 60
      ), rep AS (
        SELECT DISTINCT ON (o.product_id) o.sku_id, o.product_id, false AS exact
        FROM dpg_catalog.public_option o WHERE o.product_id = ANY(ARRAY(SELECT product_id FROM name_hits)) AND o.market = 'VN'
        ORDER BY o.product_id, o.price ASC NULLS LAST, o.sku_id
      ), hits AS MATERIALIZED (SELECT sku_id, product_id, exact, 0 AS src FROM code_hits UNION ALL SELECT sku_id, product_id, exact, 1 FROM rep),
      -- The view is probed by id (InitPlan array); joining it to the hit sets would scan all of it (3 s on TEST).
      po AS MATERIALIZED (SELECT ${OPTION_COLS} FROM dpg_catalog.public_option o WHERE o.sku_id = ANY(ARRAY(SELECT sku_id FROM hits)) AND o.market = 'VN')
      SELECT ${OPTION_COLS}, h.exact FROM hits h JOIN po o ON o.sku_id = h.sku_id
      ORDER BY h.exact DESC, h.src, upper(o.mfr_code), o.sku_id LIMIT $3`, [names, key, limit, keyLike])
}
/** Suggestion item of one search row: every field comes from the row itself (code, name, brand, price, list price, type, verified photo). */
export function searchItem(row: Row): SearchItem {
  const price = money(row.price), list = money(row.list_price)
  return { sku: row.mfr_code, name: row.name, brand: row.brand, price, old: price && list && list > price ? list : null, type: row.type48, series: null, image: photo(row) }
}
export async function search(env: Env, text: string, limit = 24): Promise<{ cards: Card[]; items: SearchItem[] }> {
  const s = text.trim().slice(0, 80)
  if (s.length < 2) return { cards: [], items: [] }
  return withCatalogue(env, async q => {
    const rows = await searchRows(q, s, limit, searchRead(env))
    // Search cards are SKU-level: the card id is the SKU so the selected identity survives click-through.
    const cards = toCards(rows, await loadCtx(q, rows)).map(c => ({ ...c, id: 's' + c.options[0].skuId }))
    return { cards, items: cards.map(c => ({ sku: c.options[0].code, name: c.name, brand: c.brand, price: c.options[0].price, old: c.options[0].old, type: c.type, series: null, image: c.options[0].photo })) }
  })
}
/**
 * Header suggestions (#696 P0-1): the same rows, in the same order, without the card context read. A suggestion shows only code, name, brand,
 * price, list price, type and photo, which toOption derives from the row alone (the context adds spec, voucher, colour and eligibility, none shown);
 * searchItem is that derivation, so the items are identical to search().items.
 */
export async function suggest(env: Env, text: string, limit = 24): Promise<{ items: SearchItem[] }> {
  const s = text.trim().slice(0, 80)
  if (s.length < 2) return { items: [] }
  return withCatalogue(env, async q => ({ items: (await searchRows(q, s, limit, searchRead(env))).map(searchItem) }))
}

/** Home "Ưu đãi độc quyền online" (PL-D01..D07): products with a valid verified online voucher, best voucher SKU per product.
 *  Automatic ranking (no pinning capability exists): voucher amount desc, then product id. Real data only. */
export type Showcase = { cards: Card[]; groups: Record<string, string[]>; all: string[] }
export async function voucherShowcase(env: Env, perGroup = 8): Promise<Showcase> { return withCatalogue(env, q => voucherRead(q, perGroup)) }
async function voucherRead(q: Q, perGroup = 8): Promise<Showcase> {
  {
    const rows = await q<Row & { amount_vnd: string }>(`
      WITH v AS (SELECT * FROM dpg_catalog.read_public_voucher_skus(NULL)),
      best AS (SELECT DISTINCT ON (v.product_id) v.sku_id, v.product_id, v.type48, v.amount_vnd FROM v ORDER BY v.product_id, v.amount_vnd DESC, v.sku_id),
      ranked AS (SELECT b.*, row_number() OVER (PARTITION BY left(b.type48, 3) ORDER BY b.amount_vnd DESC, b.product_id) AS rn FROM best b),
      pick AS MATERIALIZED (SELECT * FROM ranked WHERE rn <= $1),
      -- The picked SKUs are probed by id (InitPlan array, #696): the former join to the view scanned all of it (747 -> 156 ms on TEST).
      po AS MATERIALIZED (SELECT ${OPTION_COLS} FROM dpg_catalog.public_option o WHERE o.sku_id = ANY(ARRAY(SELECT sku_id FROM pick)))
      SELECT o.*, r.amount_vnd FROM pick r JOIN po o ON o.sku_id = r.sku_id ORDER BY r.amount_vnd DESC, r.product_id LIMIT 96`, [perGroup])
    const cards = await toCardsExport(rows, q)
    const kept = cards.filter(c => c.options[0].voucher > 0) // re-verified through read_public_option_extras
    const groups: Record<string, string[]> = {}
    for (const c of kept) (groups[groupOf(c.type)] ??= []).push(c.id)
    return { cards: kept, groups, all: kept.slice(0, 12).map(c => c.id) }
  }
}

/** Homepage sale listing: buyable options whose accepted list price is above the current price (true pricing data, no campaign or countdown). */
export async function saleShowcase(env: Env, perGroup = 8): Promise<Showcase> { return withCatalogue(env, q => saleRead(q, perGroup)) }
async function saleRead(q: Q, perGroup = 8): Promise<Showcase> {
  {
    const rows = await q<Row>(`
      WITH s AS MATERIALIZED (SELECT * FROM dpg_catalog.read_public_sale_skus(NULL)),
      best AS (SELECT DISTINCT ON (s.product_id) s.sku_id, s.product_id, s.type48, (s.list_price - s.price) / s.list_price AS disc FROM s ORDER BY s.product_id, (s.list_price - s.price) / s.list_price DESC, s.sku_id),
      ranked AS (SELECT b.*, row_number() OVER (PARTITION BY left(b.type48, 3) ORDER BY b.disc DESC, b.product_id) AS rn FROM best b),
      pick AS MATERIALIZED (SELECT * FROM ranked WHERE rn <= $1),
      -- Probed by id (#696, 862 -> 555 ms on TEST); the image condition is applied to the probed rows, before the limit, as before.
      po AS MATERIALIZED (SELECT ${OPTION_COLS} FROM dpg_catalog.public_option o WHERE o.sku_id = ANY(ARRAY(SELECT sku_id FROM pick)))
      SELECT o.* FROM pick r JOIN po o ON o.sku_id = r.sku_id
      WHERE o.image_url IS NOT NULL AND o.image_state IN ('delivered','live_cdn') ORDER BY r.disc DESC, r.product_id LIMIT 96`, [perGroup])
    const cards = (await toCardsExport(rows, q)).filter(c => c.options[0].old !== null)
    const groups: Record<string, string[]> = {}
    for (const c of cards) (groups[groupOf(c.type)] ??= []).push(c.id)
    return { cards, groups, all: cards.slice(0, 12).map(c => c.id) }
  }
}

const EMPTY_SHOWCASE = (): Showcase => ({ cards: [], groups: {}, all: [] })
// An overloaded or unreachable database is not retried (that would add load exactly when it hurts); a statement error is.
const transientDbError = (e: unknown) => /timeout|cancel|terminat|connect|ECONN|too many/i.test(String((e as Error)?.message ?? e))
/**
 * Both optional Home showcases on ONE read-only connection (#696 M1): their reads travel together (one round trip each step) instead of holding two
 * of the pool's few origin connections. Failure isolation is kept: if the shared read fails with a statement error, each showcase is read again on
 * its own and only the one that fails again is left out (it was always optional: the section stays hidden, the Homepage stays up).
 */
export async function promoShowcases(env: Env, perGroup = 8): Promise<{ voucher: Showcase; sale: Showcase }> {
  // Optional (#696 stability): not read while the isolate is overloaded; the sections stay hidden as after a failed read.
  if (dbOverloaded()) { console.log(JSON.stringify({ event: 'OPTIONAL_READ_DEFERRED', name: 'home-showcases' })); return { voucher: EMPTY_SHOWCASE(), sale: EMPTY_SHOWCASE() } }
  try {
    const [voucher, sale] = await withCatalogue(env, q => Promise.all([voucherRead(q, perGroup), saleRead(q, perGroup)]))
    return { voucher, sale }
  } catch (e) {
    console.error(JSON.stringify({ event: 'PROMO_SHARED_READ_FAILED', message: String((e as Error)?.message ?? e).slice(0, 120) }))
    if (transientDbError(e)) return { voucher: EMPTY_SHOWCASE(), sale: EMPTY_SHOWCASE() }
    const [voucher, sale] = await Promise.all([voucherShowcase(env, perGroup).catch(EMPTY_SHOWCASE), saleShowcase(env, perGroup).catch(EMPTY_SHOWCASE)])
    return { voucher, sale }
  }
}

export type LegacyState = { state: 'public'; code: string } | { state: 'retired' } | { state: 'held' } | { state: 'unlinked' }
export async function legacyProduct(env: Env, slug: string): Promise<LegacyState> {
  return withCatalogue(env, async q => {
    const r = (await q<{ mfr_code: string | null; state: string }>(`SELECT mfr_code, state FROM dpg_catalog.read_public_legacy_redirect($1::text[]) LIMIT 1`, [[slug]]))[0]
    if (!r) return { state: 'unlinked' as const }
    if (r.state === 'public' && r.mfr_code) return { state: 'public' as const, code: r.mfr_code }
    return { state: r.state === 'retired' ? 'retired' as const : 'held' as const }
  })
}
export async function sitemapCodes(env: Env): Promise<string[]> {
  return withCatalogue(env, async q => (await q<{ mfr_code: string }>(`SELECT mfr_code FROM dpg_catalog.read_public_sitemap() ORDER BY product_id`)).map(r => r.mfr_code), { timeoutMs: 12000 })
}

/** Indexable Products per brand and type48 (one grouped read of the view read_public_sitemap scans). Used by the sitemap and the brand pages. */
export async function sitemapBrandTypeCounts(env: Env): Promise<BrandTypeCounts> {
  return withCatalogue(env, async q => {
    const out: BrandTypeCounts = {}
    for (const r of await q<{ brand: string; type48: string; n: number }>(
      `SELECT o.brand, o.type48, count(DISTINCT o.product_id)::int AS n FROM dpg_catalog.public_option o WHERE o.market = 'VN' AND o.can_index AND o.brand IS NOT NULL GROUP BY o.brand, o.type48`)) (out[r.brand] ??= {})[r.type48] = Number(r.n)
    return out
  }, { timeoutMs: 12000 })
}
let brandCache: { at: number; value: BrandTypeCounts } | null = null
/** Same counts for the brand pages: kept in memory for an hour so a page never waits for them twice; null when the catalogue cannot answer and nothing is cached. */
export async function brandTypeCounts(env: Env): Promise<BrandTypeCounts | null> {
  if (brandCache && Date.now() - brandCache.at < 3_600_000) return brandCache.value
  try { brandCache = { at: Date.now(), value: await sitemapBrandTypeCounts(env) }; return brandCache.value } catch { return brandCache?.value ?? null }
}

export type DocItem = { title: string; url: string; type: 'pdf' | 'cad' | 'image'; order: number }
let documentsFn: Promise<boolean> | undefined
/** Legacy product documents (non-critical, loaded after the first render). Public rows only; the function returns exact-link PUBLIC documents of listable options. */
export async function documents(env: Env, skuId: string): Promise<DocItem[]> {
  if (!/^\d{1,18}$/.test(skuId)) return []
  return withCatalogue(env, async q => {
    documentsFn ??= q<{ ok: boolean }>(`SELECT to_regprocedure('dpg_catalog.read_public_documents(bigint[])') IS NOT NULL AS ok`).then(r => r[0]?.ok === true)
    if (!(await documentsFn.catch(() => false))) { documentsFn = undefined; return [] }
    const rows = await q<{ title: string; url: string; doc_type: string; sort_order: number }>(
      `SELECT title, url, doc_type, sort_order FROM dpg_catalog.read_public_documents($1::bigint[])`, [[skuId]])
    return rows.filter(r => /^https:\/\//.test(r.url) && ['pdf', 'cad', 'image'].includes(r.doc_type))
      .map(r => ({ title: r.title, url: r.url, type: r.doc_type as DocItem['type'], order: r.sort_order }))
  }, { timeoutMs: 5000 })
}
