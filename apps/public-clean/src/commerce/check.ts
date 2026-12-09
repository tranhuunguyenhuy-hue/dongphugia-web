// COM-01 · POST /api/v2/cart/check — stateless, authoritative batch check of exact SKU lines (DPG-43 v1.0.3, #703).
// One batched read on the PUBLIC (read-only, identity-proven) path: public_option + voucher extras for ALL lines in one round trip.
// The cart lives in the browser; nothing is stored. Prices, vouchers and terms are always the server's. No amount is ever invented.
import type { Env } from '../env'
import { OPTION_COLS, money, photo, type Row } from '../data/catalogue'
import { withCatalogue } from '../data/db'

/** Legacy compatibility profile (DPG-43 CM-19): a CONFIGURED limit refuses the WHOLE request and never splits. */
export const LIMITS = { lines: 20, qty: 99 } as const

export type LineIn = { sku: string; qty: number; productKey?: string }
export type Refusal = { status: number; code: string; details?: Record<string, unknown> }
export interface CartLine {
  key: string; sku: string; productKey: string | null; code: string | null; brand: string | null; name: string | null; finish: string | null; image: string | null
  qty: number; state: 'ok' | 'unavailable'; buy: boolean; quote: boolean
  unitPriceVnd: number | null; listPriceVnd: number | null; voucherUnitVnd: number
  lineSubtotalVnd: number | null; lineVoucherVnd: number; selected: boolean
}
export interface Totals { merchandiseVnd: number; voucherVnd: number; feesVnd: null; shippingVnd: null; netVnd: number; payableVnd: null }
export interface CheckResult {
  lines: CartLine[]; totals: Totals | null; termsDigest: string | null
  submit: { order: boolean; rfq: boolean; reasons: ('MIXED_SELECTION' | 'NOT_BUYABLE' | 'UNAVAILABLE_LINES')[] }
  unselected: { sku: string }[]
  voucher: { code: string; amountVnd: number; stacksWithSale: boolean; eligibleSubtotalVnd: number; excludedLines: { sku: string }[] } | null
}
export type VoucherRow = { sku_id: string; value: string | null; label: string | null; value_type: string | null }

const SKU = /^[1-9][0-9]{0,17}$/
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Validates the request body shape. Returns the typed input or a whole-request refusal (never partial, never merged). */
export function parseCheckBody(body: unknown): { lines: LineIn[]; selection: string[] | null; voucherCode: string | null } | Refusal {
  const bad = (code: string, details?: Record<string, unknown>): Refusal => ({ status: 400, code, details })
  if (!isObject(body)) return bad('VALIDATION_FAILED')
  for (const k of Object.keys(body)) if (!['lines', 'selection', 'voucherCode'].includes(k)) return bad('VALIDATION_FAILED')
  const raw = body.lines
  if (!Array.isArray(raw) || raw.length < 1) return bad('INVALID_ITEMS')
  if (raw.length > LIMITS.lines) return bad('INVALID_ITEMS', { limit: LIMITS.lines })
  const lines: LineIn[] = [], seen = new Set<string>()
  for (const l of raw) {
    if (!isObject(l)) return bad('VALIDATION_FAILED')
    for (const k of Object.keys(l)) if (!['sku', 'qty', 'productKey'].includes(k)) return bad('VALIDATION_FAILED')
    if (typeof l.sku !== 'string' || !SKU.test(l.sku)) return bad('VALIDATION_FAILED')
    if (typeof l.qty !== 'number' || !Number.isSafeInteger(l.qty) || l.qty < 1) return bad('INVALID_QUANTITY')
    if (l.qty > LIMITS.qty) return bad('INVALID_QUANTITY', { limit: LIMITS.qty })
    if (l.productKey !== undefined && (typeof l.productKey !== 'string' || !/^[0-9]{1,18}$/.test(l.productKey))) return bad('VALIDATION_FAILED')
    if (seen.has(l.sku)) return bad('DUPLICATE_LINE') // lines are never merged
    seen.add(l.sku)
    lines.push({ sku: l.sku, qty: l.qty, ...(l.productKey ? { productKey: l.productKey } : {}) })
  }
  let selection: string[] | null = null
  if (body.selection !== undefined && body.selection !== null) {
    if (!Array.isArray(body.selection)) return bad('INVALID_SELECTION')
    selection = []
    for (const s of body.selection) {
      const sku = isObject(s) ? s.sku : undefined
      if (typeof sku !== 'string' || !seen.has(sku) || selection.includes(sku)) return bad('INVALID_SELECTION') // a selected line must be in lines
      selection.push(sku)
    }
  }
  const code = body.voucherCode
  if (code !== undefined && code !== null && (typeof code !== 'string' || code.length > 40)) return bad('VALIDATION_FAILED')
  return { lines, selection, voucherCode: typeof code === 'string' && code.trim() ? code.trim() : null }
}

/** Same rule the cards use: a voucher shows only when it is positive and strictly below the unit price. */
const voucherOf = (price: number | null, v: VoucherRow | undefined) => {
  const amount = Number(v?.value)
  return price && Number.isSafeInteger(amount) && amount > 0 && amount < price ? amount : 0
}

async function digest(parts: unknown): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(parts)))
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('')
}

/** Pure decision from already-read rows. `rows`/`vouchers` are the server's data at `priceAt`; nothing from the client is a price. */
export async function evaluate(input: { lines: LineIn[]; selection: string[] | null }, rows: Row[], vouchers: VoucherRow[]): Promise<CheckResult | Refusal> {
  const byId = new Map(rows.map(r => [String(r.sku_id), r])), vById = new Map(vouchers.map(v => [String(v.sku_id), v]))
  const selected = new Set(input.selection ?? input.lines.map(l => l.sku))
  const lines: CartLine[] = input.lines.map(l => {
    const r = byId.get(l.sku)
    if (!r || (l.productKey && String(r.product_id) !== l.productKey)) {
      return { key: l.sku, sku: l.sku, productKey: null, code: null, brand: null, name: null, finish: null, image: null, qty: l.qty, state: 'unavailable', buy: false, quote: false, unitPriceVnd: null, listPriceVnd: null, voucherUnitVnd: 0, lineSubtotalVnd: null, lineVoucherVnd: 0, selected: selected.has(l.sku) }
    }
    const price = money(r.price), list = money(r.list_price)
    const buy = !!(r.can_buy && price)
    const unit = buy ? voucherOf(price, vById.get(l.sku)) : 0
    return {
      key: l.sku, sku: l.sku, productKey: String(r.product_id), code: r.mfr_code, brand: r.brand, name: r.name, finish: r.option_label?.trim() || null, image: photo(r),
      qty: l.qty, state: 'ok', buy, quote: !!r.can_quote, unitPriceVnd: buy ? price : null, listPriceVnd: buy && price && list && list > price ? list : null,
      voucherUnitVnd: unit, lineSubtotalVnd: buy ? price! * l.qty : null, lineVoucherVnd: unit * l.qty, selected: selected.has(l.sku),
    }
  })
  const sel = lines.filter(l => l.selected)
  const unavailable = sel.some(l => l.state === 'unavailable')
  const allBuy = sel.length > 0 && sel.every(l => l.buy), someBuy = sel.some(l => l.buy)
  const reasons: CheckResult['submit']['reasons'] = []
  if (unavailable) reasons.push('UNAVAILABLE_LINES')
  if (someBuy && !allBuy) reasons.push('MIXED_SELECTION')
  else if (sel.length > 0 && !allBuy) reasons.push('NOT_BUYABLE')
  const order = allBuy && !unavailable
  const rfq = sel.length > 0 && !unavailable && sel.every(l => l.quote)
  let totals: Totals | null = null, voucher: CheckResult['voucher'] = null, termsDigest: string | null = null
  if (order) {
    const merchandiseVnd = sel.reduce((n, l) => n + l.lineSubtotalVnd!, 0), voucherVnd = sel.reduce((n, l) => n + l.lineVoucherVnd, 0)
    // BA2: equal is allowed, one VND more is rejected, never clamped. (Each unit voucher is < its price, so this holds by construction; it is re-asserted here.)
    if (voucherVnd > merchandiseVnd) return { status: 409, code: 'VOUCHER_EXCEEDS_ELIGIBLE_SUBTOTAL' }
    totals = { merchandiseVnd, voucherVnd, feesVnd: null, shippingVnd: null, netVnd: merchandiseVnd - voucherVnd, payableVnd: null }
    const withVoucher = sel.filter(l => l.voucherUnitVnd > 0)
    if (voucherVnd > 0) voucher = { code: 'ONLINE', amountVnd: voucherVnd, stacksWithSale: true, eligibleSubtotalVnd: withVoucher.reduce((n, l) => n + l.lineSubtotalVnd!, 0), excludedLines: sel.filter(l => l.voucherUnitVnd === 0).map(l => ({ sku: l.sku })) }
    termsDigest = await digest({ v: 1, lines: [...sel].sort((a, b) => (a.sku < b.sku ? -1 : 1)).map(l => [l.sku, l.qty, l.unitPriceVnd, l.voucherUnitVnd]), totals })
  }
  return { lines, totals, termsDigest, submit: { order, rfq, reasons }, unselected: lines.filter(l => !l.selected).map(l => ({ sku: l.sku })), voucher }
}

/** One batched read (public_option + voucher extras) for all lines. No per-line query. */
export async function cartCheck(env: Env, body: unknown): Promise<{ result: CheckResult; priceAt: string } | Refusal> {
  const input = parseCheckBody(body)
  if ('status' in input) return input
  // The catalogue has no voucher codes: a code can never match a program, so it is refused instead of silently ignored or invented.
  if (input.voucherCode) return { status: 409, code: 'VOUCHER_NOT_ELIGIBLE' }
  const ids = input.lines.map(l => l.sku)
  const priceAt = new Date().toISOString()
  const { rows, vouchers } = await withCatalogue(env, async q => {
    const [rows, vouchers] = await Promise.all([
      q<Row>(`SELECT ${OPTION_COLS} FROM dpg_catalog.public_option o WHERE o.sku_id = ANY($1::bigint[]) AND o.market = 'VN'`, [ids]),
      q<VoucherRow>(`SELECT sku_id, value, label, value_type FROM dpg_catalog.read_public_option_extras($1::bigint[]) WHERE kind = 'voucher'`, [ids]),
    ])
    return { rows, vouchers }
  })
  const out = await evaluate(input, rows, vouchers)
  return 'status' in out ? out : { result: out, priceAt }
}
