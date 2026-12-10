// #704 slices 2-4 staff operations on the NEW transaction schema dpg_txn: orders (fees, payment instruction/record, fulfilment, status, note, delivery details), quote versions
// (issue, withdraw, external acceptance with evidence), customer-visible negotiation events and change/cancel resolution. Same rules as rfq-handlers.ts: RBAC before any database call,
// parameterised SQL only, the connection's own role holds EXECUTE on exactly the admin_* functions (no table grant, no SET ROLE), optimistic version inside the function,
// one audit row in the same transaction, search terms never in a URL. No capability tier is invented: existing role permissions only (orders:update_status, quotes:update).
import { z } from 'zod'
import { ApiError, requirePermission, type Context, type Db } from './core.ts'
import type { Permission } from './permissions.ts'
import { parseJson, validate } from './resource-handlers.ts'

type Deps = { db: Db }
type Result = { status: number; body: unknown }
type Row = Record<string, unknown>

const ORDER_CODE = /^DH-[0-9A-F]{10}$/, RFQ_CODE = /^BG-[0-9A-F]{10}$/, REF = /^CR-[0-9A-F]{8}$/
/** Until the TEST plan is applied (or after a rollback) every route answers 503 COMMERCE_NOT_READY instead of a 500. */
const SCHEMA_MISSING = new Set(['42P01', '3F000', '42501', '42883'])
const FN_ERRORS: Record<string, [number, string]> = {
  NOT_FOUND_ADMIN: [404, 'NOT_FOUND'], VERSION_CONFLICT: [409, 'VERSION_CONFLICT'], VALIDATION_FAILED: [400, 'VALIDATION_FAILED'], STATE_NOT_ALLOWED: [409, 'STATE_NOT_ALLOWED'],
  COSTS_NOT_CONFIRMED: [409, 'COSTS_NOT_CONFIRMED'], FULFILMENT_DETAILS_INCOMPLETE: [409, 'FULFILMENT_DETAILS_INCOMPLETE'], ORDER_CANCELLED: [409, 'ORDER_CANCELLED'],
  RFQ_CLOSED: [409, 'RFQ_CLOSED'], OFFER_EXPIRED: [409, 'OFFER_EXPIRED'], INCOMPLETE_EVIDENCE: [400, 'INCOMPLETE_EVIDENCE'], FRESH_ACCEPTANCE_REQUIRED: [409, 'FRESH_ACCEPTANCE_REQUIRED'], PRODUCT_UNAVAILABLE: [409, 'PRODUCT_UNAVAILABLE'],
}
const code = (value: string, re: RegExp) => { if (!re.test(value)) throw new ApiError(404, 'NOT_FOUND'); return value }

function unwrap(result: Row | undefined): Row {
  if (!result || result.ok !== true) {
    const [status, errorCode] = FN_ERRORS[String(result?.code ?? '')] ?? [500, 'INTERNAL']
    throw new ApiError(status, errorCode, status === 400 ? ['payload'] : undefined)
  }
  return result
}
async function audit(tx: Db, ctx: Context, action: string, value: Row) {
  // entity_id is an integer and these records are keyed by code: the code travels in new_value (entity_id stays null, never a fake id). Free text and contact values are never copied here.
  await tx.query(`insert into dpg_app.audit_logs (user_id, action, entity_type, entity_id, old_value, new_value, ip_address) values ($1, $2, 'txn', null, null, $3::text::jsonb, $4)`,
    [ctx.session!.userId, `txn.${action}`, JSON.stringify({ ...value, _meta: { request_id: ctx.request_id } }), ctx.ip.slice(0, 45) || null])
}
/** One staff function + its audit row in ONE transaction. */
async function run(deps: Deps, ctx: Context, fn: string, types: string, params: unknown[], action: string, auditValue: Row): Promise<Row> {
  try {
    return await deps.db.transaction(async (tx) => {
      // A jsonb parameter is sent as TEXT and cast in SQL: the postgres.js driver would otherwise encode a JS string a second time (a JSON string, not an object) and the function would see jsonb_typeof = 'string'.
      const castOf = (type?: string) => (!type ? '' : type === 'jsonb' ? '::text::jsonb' : `::${type}`)
      const placeholders = params.map((_, i) => `$${i + 1}${castOf(types.split(',')[i])}`).join(', ')
      const r = unwrap((await tx.query<{ r: Row }>(`select dpg_txn.${fn}(${placeholders}) as r`, params))[0]?.r)
      if (action) await audit(tx, ctx, action, auditValue)
      return r
    })
  } catch (error) {
    if (SCHEMA_MISSING.has((error as { code?: string })?.code ?? '')) throw new ApiError(503, 'COMMERCE_NOT_READY')
    throw error
  }
}
const staffRef = (ctx: Context) => `u${ctx.session!.userId}`
const ver = z.number().int().min(0).max(2_147_483_647)
const text = (max: number) => z.string().trim().min(1).max(max)

// ------------------------------------------------------------------------------------------------ orders
export async function listOrders(deps: Deps, ctx: Context, body: string): Promise<Result> {
  requirePermission(ctx, 'orders:read')
  const q = validate(z.object({ status: z.enum(['new', 'processing', 'done', 'cancelled']).optional(), page: z.coerce.number().int().min(1).max(10000).default(1), limit: z.coerce.number().int().min(1).max(50).default(25) }).strict(), parseJson(body))
  const r = await run(deps, ctx, 'admin_order_list', 'text,integer,integer', [q.status ?? null, q.limit, (q.page - 1) * q.limit], '', {})
  return { status: 200, body: { data: { items: r.items, total: Number(r.total), page: q.page, limit: q.limit } } }
}
export async function getOrder(deps: Deps, ctx: Context, orderCode: string): Promise<Result> {
  requirePermission(ctx, 'orders:read')
  const r = await run(deps, ctx, 'admin_order_get', '', [code(orderCode, ORDER_CODE)], '', {})
  return { status: 200, body: { data: r.order } }
}

type Action = { perm: Permission; fn: string; types: string; schema: z.ZodType<Record<string, unknown>>; params: (c: string, b: Record<string, unknown>, ctx: Context) => unknown[]; audit: (b: Record<string, unknown>) => Row; name: string; out: (r: Row) => unknown }
const base = { expected_version: ver }
const ORDER_ACTIONS: Record<string, Action> = {
  status: { perm: 'orders:update_status', fn: 'admin_order_set_status', types: 'text,text,integer,text', name: 'order.status', schema: z.object({ status: z.enum(['processing', 'done']), ...base }).strict(),
    params: (c, b, x) => [c, b.status, b.expected_version, staffRef(x)], audit: (b) => ({ status: b.status }), out: (r) => ({ status: r.status, version: r.version }) },
  note: { perm: 'orders:edit_note', fn: 'admin_order_add_note', types: 'text,text,integer,text', name: 'order.note', schema: z.object({ note: text(1500), ...base }).strict(),
    params: (c, b, x) => [c, b.note, b.expected_version, staffRef(x)], audit: () => ({}), out: (r) => ({ version: r.version }) },      // the note text stays in the staff history, never in the audit row
  details: { perm: 'orders:update_status', fn: 'admin_order_record_details', types: 'text,text,integer,text', name: 'order.details', schema: z.object({ address: text(300), ...base }).strict(),
    params: (c, b, x) => [c, b.address, b.expected_version, staffRef(x)], audit: () => ({}), out: (r) => ({ version: r.version }) },
  fees: { perm: 'orders:update_status', fn: 'admin_order_confirm_fees', types: 'text,bigint,integer,text', name: 'order.fees', schema: z.object({ feesVnd: z.number().int().min(0).max(99_999_999_999), ...base }).strict(),
    params: (c, b, x) => [c, b.feesVnd, b.expected_version, staffRef(x)], audit: (b) => ({ feesVnd: b.feesVnd }), out: (r) => ({ order: r.order, version: r.version }) },
  instruction: { perm: 'orders:update_status', fn: 'admin_order_issue_instruction', types: 'text,integer,text', name: 'order.instruction', schema: z.object({ method: z.literal('transfer'), ...base }).strict(),
    params: (c, b, x) => [c, b.expected_version, staffRef(x)], audit: () => ({ method: 'transfer' }), out: (r) => ({ order: r.order, version: r.version }) },
  payments: { perm: 'orders:update_status', fn: 'admin_order_record_payment', types: 'text,text,bigint,text,integer,text,uuid,timestamptz', name: 'order.payment', schema: z.discriminatedUnion('method', [
    z.object({ method: z.literal('cod'), amountVnd: z.number().int().positive().max(Number.MAX_SAFE_INTEGER), proofRef: text(200), ...base }).strict(),
    z.object({ method: z.literal('transfer'), amountVnd: z.number().int().positive().max(Number.MAX_SAFE_INTEGER), proofRef: text(200),
      instructionId: z.string().uuid(), receivedAt: z.string().datetime({ offset: true }), ...base }).strict(),
  ]),
    params: (c, b, x) => [c, b.method, b.amountVnd, b.proofRef, b.expected_version, staffRef(x), b.instructionId ?? null, b.receivedAt ?? null], audit: (b) => ({ method: b.method, amountVnd: b.amountVnd }), out: (r) => ({ order: r.order, version: r.version }) },   // proofRef is a reference, kept in dpg_txn only
  fulfilments: { perm: 'orders:update_status', fn: 'admin_order_record_fulfilment', types: 'text,text,text,integer,text', name: 'order.fulfilment', schema: z.object({ state: z.enum(['in_progress', 'completed']), note: z.string().trim().max(1000).optional(), ...base }).strict(),
    params: (c, b, x) => [c, b.state, b.note ?? null, b.expected_version, staffRef(x)], audit: (b) => ({ state: b.state }), out: (r) => ({ order: r.order, version: r.version }) },
  events: { perm: 'orders:update_status', fn: 'admin_event_append', types: 'text,text,text,text,integer,text', name: 'order.event', schema: z.object({ kind: z.literal('negotiation_note'), message: text(1500), ...base }).strict(),
    params: (c, b, x) => ['order', c, b.kind, b.message, b.expected_version, staffRef(x)], audit: (b) => ({ kind: b.kind }), out: (r) => ({ version: r.version }) },
}
export async function orderAction(deps: Deps, ctx: Context, orderCode: string, action: string, body: string): Promise<Result> {
  const a = ORDER_ACTIONS[action]; if (!a) throw new ApiError(404, 'NOT_FOUND')
  requirePermission(ctx, a.perm)
  const c = code(orderCode, ORDER_CODE), input = validate(a.schema, parseJson(body))
  const r = await run(deps, ctx, a.fn, a.types, a.params(c, input, ctx), a.name, { code: c, ...a.audit(input) })
  return { status: 200, body: { data: a.out(r) } }
}
const resolveSchema = z.object({ resolution: z.enum(['reject', 'accept_cancel', 'propose']), reason: z.string().trim().max(1000).optional(),
  proposal: z.object({ lines: z.array(z.object({ sku: z.string().regex(/^[1-9][0-9]{0,17}$/), qty: z.number().int().min(1).max(99), unitSellingVnd: z.number().int().min(1).max(9_999_999_999_999) }).strict()).min(1).max(20),
    fees: z.object({ state: z.enum(['none', 'pending', 'confirmed']), vnd: z.number().int().min(0).max(99_999_999_999).nullable().optional() }).strict() }).strict().optional(), ...base }).strict()
export async function resolveChange(deps: Deps, ctx: Context, orderCode: string, ref: string, body: string): Promise<Result> {
  requirePermission(ctx, 'orders:update_status')
  const c = code(orderCode, ORDER_CODE), r = code(ref, REF), input = validate(resolveSchema, parseJson(body))
  const out = await run(deps, ctx, 'admin_change_resolve', 'text,text,text,text,jsonb,integer,text', [c, r, input.resolution, input.reason ?? null, input.proposal ? JSON.stringify(input.proposal) : null, input.expected_version, staffRef(ctx)], 'order.change_resolve', { code: c, ref: r, resolution: input.resolution })
  return { status: 200, body: { data: { order: out.order, changeRequest: out.changeRequest, version: out.version } } }
}

// ------------------------------------------------------------------------------------------------ RFQ quotes
const issueSchema = z.object({ lines: z.array(z.object({ sku: z.string().regex(/^[1-9][0-9]{0,17}$/), qty: z.number().int().min(1).max(99), unitVnd: z.number().int().min(1).max(9_999_999_999_999) }).strict()).min(1).max(20),
  discountVnd: z.number().int().min(0).max(99_999_999_999_999), fees: z.object({ state: z.enum(['none', 'confirmed']), vnd: z.number().int().min(0).max(99_999_999_999).nullable().optional() }).strict(),
  expiresAt: z.string().datetime({ offset: true }).refine((value) => Date.parse(value) > Date.now()), terms: text(4000), ...base }).strict()
export async function issueVersion(deps: Deps, ctx: Context, rfqCode: string, body: string): Promise<Result> {
  requirePermission(ctx, 'quotes:update')
  const c = code(rfqCode, RFQ_CODE), i = validate(issueSchema, parseJson(body))
  const r = await run(deps, ctx, 'admin_rfq_issue_version', 'text,jsonb,bigint,text,bigint,timestamptz,text,integer,text', [c, JSON.stringify(i.lines), i.discountVnd, i.fees.state, i.fees.vnd ?? null, i.expiresAt, i.terms, i.expected_version, staffRef(ctx)], 'rfq.issue_version', { code: c, lines: i.lines.length, discountVnd: i.discountVnd, fees: i.fees.state })
  return { status: 201, body: { data: { version: r.version, rfqVersion: r.rfqVersion } } }
}
export async function withdrawVersion(deps: Deps, ctx: Context, rfqCode: string, version: number, body: string): Promise<Result> {
  requirePermission(ctx, 'quotes:update')
  const c = code(rfqCode, RFQ_CODE), v = validate(z.object({ reason: z.string().trim().max(1000).optional(), ...base }).strict(), parseJson(body))
  if (!Number.isInteger(version) || version < 1) throw new ApiError(404, 'NOT_FOUND')
  const r = await run(deps, ctx, 'admin_rfq_withdraw_version', 'text,integer,text,integer,text', [c, version, v.reason ?? null, v.expected_version, staffRef(ctx)], 'rfq.withdraw_version', { code: c, version })
  return { status: 200, body: { data: { rfqVersion: r.rfqVersion } } }
}
const evidence = z.object({ channel: text(60), recordedAt: z.string().datetime({ offset: true }), reference: text(200) }).strict()
export async function externalAcceptance(deps: Deps, ctx: Context, rfqCode: string, body: string): Promise<Result> {
  requirePermission(ctx, 'quotes:update')
  const c = code(rfqCode, RFQ_CODE), v = validate(z.object({ version: z.number().int().min(1).max(10000), evidence, ...base }).strict(), parseJson(body))
  const r = await run(deps, ctx, 'admin_rfq_external_acceptance', 'text,integer,jsonb,integer,text', [c, v.version, JSON.stringify(v.evidence), v.expected_version, staffRef(ctx)], 'rfq.external_acceptance', { code: c, version: v.version, channel: v.evidence.channel })
  return { status: r.recognized ? 200 : 201, body: { data: { order: r.order, recognized: r.recognized === true } } }
}
export async function rfqEvent(deps: Deps, ctx: Context, rfqCode: string, body: string): Promise<Result> {
  requirePermission(ctx, 'quotes:update')
  const c = code(rfqCode, RFQ_CODE), v = validate(z.object({ kind: z.enum(['adjustment_answered', 'adjustment_declined', 'negotiation_note']), message: text(1500), ...base }).strict(), parseJson(body))
  const r = await run(deps, ctx, 'admin_event_append', 'text,text,text,text,integer,text', ['rfq', c, v.kind, v.message, v.expected_version, staffRef(ctx)], 'rfq.event', { code: c, kind: v.kind })
  return { status: 201, body: { data: { version: r.version } } }
}
