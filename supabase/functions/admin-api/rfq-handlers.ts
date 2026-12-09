// ADM-COM-01 (relevant slice, #703): staff inbox for RFQs stored in the NEW schema dpg_txn (release/plans/test-commerce-foundation).
// Staff can list, read the submitted lines/contact, move the operational status new -> processing -> done | cancelled and write an internal note.
// They cannot edit lines, contact data or prices, and nothing here issues a quote or creates an order (#704). Rules as the rest of the Admin API:
// RBAC before any database call, parameterised SQL only, the connection's own role (dpg_admin_api_test, startup option) holds EXECUTE on exactly the four staff functions
// (plan step admin-inbox; no table grant, no SET ROLE), optimistic version check inside the function, audit row in the same transaction, search terms never travel in a URL.
import { z } from 'zod'
import { ApiError, requirePermission, type Context, type Db } from './core.ts'
import { parseJson, validate } from './resource-handlers.ts'

type Deps = { db: Db }
type Result = { status: number; body: unknown }
type Row = Record<string, unknown>

const STATUSES = ['new', 'processing', 'done', 'cancelled'] as const
const CODE = /^[A-Za-z0-9-]{4,40}$/
/** Until the TEST plan is applied (or after a rollback) every route answers 503 COMMERCE_NOT_READY instead of a 500. */
const SCHEMA_MISSING = new Set(['42P01', '3F000', '42501', '42883'])
const FN_ERRORS: Record<string, [number, string]> = { NOT_FOUND_ADMIN: [404, 'NOT_FOUND'], VERSION_CONFLICT: [409, 'VERSION_CONFLICT'], VALIDATION_FAILED: [400, 'VALIDATION_FAILED'] }

function codeOf(value: string): string {
  if (!CODE.test(value)) throw new ApiError(404, 'NOT_FOUND')
  return value
}

/** Runs one staff function plus its audit row in a single transaction. 42501/42883/3F000 = plan step not applied (or the grant is missing): 503, never a 500. */
async function asStaff<T>(deps: Deps, work: (tx: Db) => Promise<T>): Promise<T> {
  try {
    return await deps.db.transaction(work)
  } catch (error) {
    if (SCHEMA_MISSING.has((error as { code?: string })?.code ?? '')) throw new ApiError(503, 'COMMERCE_NOT_READY')
    throw error
  }
}

/** audit_logs.entity_id is an integer and an RFQ is keyed by uuid: the RFQ code travels in new_value instead (entity_id stays null, never a fake id). */
async function auditRfq(tx: Db, ctx: Context, action: string, value: Row, changed: string[]) {
  await tx.query(
    `insert into dpg_app.audit_logs (user_id, action, entity_type, entity_id, old_value, new_value, ip_address) values ($1, $2, 'rfq', null, null, $3::text::jsonb, $4)`,
    [ctx.session!.userId, `rfq.${action}`, JSON.stringify({ ...value, _meta: { request_id: ctx.request_id, changed_fields: changed } }), ctx.ip.slice(0, 45) || null])
}

function unwrap(result: Row | undefined): Row {
  if (!result || result.ok !== true) {
    const [status, code] = FN_ERRORS[String(result?.code ?? '')] ?? [500, 'INTERNAL']
    throw new ApiError(status, code, status === 400 ? ['status'] : undefined)
  }
  return result
}

/** Search/list is a POST with a JSON body: a customer phone must not appear in browser history, gateway or Edge access logs. */
export async function listRfqs(deps: Deps, ctx: Context, body: string): Promise<Result> {
  requirePermission(ctx, 'quotes:read')
  const query = validate(z.object({ status: z.enum(STATUSES).optional(), page: z.coerce.number().int().min(1).max(10000).default(1), limit: z.coerce.number().int().min(1).max(50).default(25) }).strict(), parseJson(body))
  const result = await asStaff(deps, async (tx) => (await tx.query<{ r: Row }>('select dpg_txn.admin_rfq_list($1, $2, $3) as r', [query.status ?? null, query.limit, (query.page - 1) * query.limit]))[0]?.r)
  const ok = unwrap(result)
  return { status: 200, body: { data: { items: ok.items, total: Number(ok.total), page: query.page, limit: query.limit } } }
}

export async function getRfq(deps: Deps, ctx: Context, code: string): Promise<Result> {
  requirePermission(ctx, 'quotes:read')
  const rfq = codeOf(code)                     // validated before any transaction is opened
  const result = await asStaff(deps, async (tx) => (await tx.query<{ r: Row }>('select dpg_txn.admin_rfq_get($1) as r', [rfq]))[0]?.r)
  return { status: 200, body: { data: unwrap(result).rfq } }
}

const change = z.object({ status: z.enum(['processing', 'done', 'cancelled']), version: z.number().int().min(1).max(2_147_483_647) }).strict()
export async function setRfqStatus(deps: Deps, ctx: Context, code: string, body: string): Promise<Result> {
  const session = requirePermission(ctx, 'quotes:update')
  const input = validate(change, parseJson(body)), rfq = codeOf(code)
  const result = await asStaff(deps, async (tx) => {
    const r = unwrap((await tx.query<{ r: Row }>('select dpg_txn.admin_rfq_set_status($1, $2, $3, $4) as r', [rfq, input.status, input.version, `u${session.userId}`]))[0]?.r)
    await auditRfq(tx, ctx, 'status', { code: rfq, status: input.status, version: r.version }, ['status'])
    return r
  })
  return { status: 200, body: { data: { status: result.status, version: result.version } } }
}

const note = z.object({ note: z.string().trim().min(1).max(1500), version: z.number().int().min(1).max(2_147_483_647) }).strict()
export async function addRfqNote(deps: Deps, ctx: Context, code: string, body: string): Promise<Result> {
  const session = requirePermission(ctx, 'quotes:update')
  const input = validate(note, parseJson(body)), rfq = codeOf(code)
  const result = await asStaff(deps, async (tx) => {
    const r = unwrap((await tx.query<{ r: Row }>('select dpg_txn.admin_rfq_add_note($1, $2, $3, $4) as r', [rfq, input.note, input.version, `u${session.userId}`]))[0]?.r)
    // The note text itself stays in the RFQ event history; the audit row records only that a note was added.
    await auditRfq(tx, ctx, 'note', { code: rfq, version: r.version }, ['note'])
    return r
  })
  return { status: 200, body: { data: { version: result.version } } }
}
