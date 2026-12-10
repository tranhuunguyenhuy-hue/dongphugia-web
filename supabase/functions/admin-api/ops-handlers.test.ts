// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { ApiError, type Context, type Db } from './core.ts'
import type { AdminRole } from './permissions.ts'
import { externalAcceptance, getOrder, issueVersion, listOrders, orderAction, resolveChange, rfqEvent, withdrawVersion } from './ops-handlers.ts'

// #704 slices 2-4: handler contract against a recording fake. Version checks, state machines, immutability and EXECUTE-only are covered against real PostgreSQL in scripts/commerce/dpg-txn-ops.integration.test.mjs.
type Call = { sql: string; params: unknown[] }
function fake(replies: Record<string, unknown> = {}, failWith?: string) {
  const calls: Call[] = []
  const tx: Db = {
    query: async (sql, params = []) => {
      calls.push({ sql, params })
      if (failWith && sql.startsWith('select dpg_txn.')) throw Object.assign(new Error('x'), { code: failWith })
      const hit = Object.entries(replies).find(([key]) => sql.includes(key))
      return (hit ? [{ r: hit[1] }] : []) as never
    },
    transaction: async () => { throw new Error('nested') },
  }
  const db: Db = { query: async () => { throw new Error('direct query outside a transaction') }, transaction: async (fn) => { calls.push({ sql: 'begin', params: [] }); const out = await fn(tx); calls.push({ sql: 'commit', params: [] }); return out } }
  return { db, calls }
}
const ctx = (role?: AdminRole): Context => ({ request_id: 'req-1', ip: '10.0.0.1', session: role ? { sessionId: 1, userId: 7, email: 'a@example.test', name: 'a', role } : undefined })
const code = async (p: Promise<unknown>) => { try { await p; return 'OK' } catch (e) { return e instanceof ApiError ? `${e.status}:${e.code}` : `ERR:${(e as Error).message}` } }
const O = 'DH-ABCDEF0123', R = 'BG-ABCDEF0123'

describe('orders / quote versions staff handlers (#704)', () => {
  it('requires a session and a permission before any database call', async () => {
    const { db, calls } = fake()
    expect(await code(listOrders({ db }, ctx(), '{}'))).toBe('401:UNAUTHENTICATED')
    expect(await code(getOrder({ db }, ctx(), O))).toBe('401:UNAUTHENTICATED')
    expect(await code(orderAction({ db }, ctx(), O, 'fees', '{"feesVnd":0,"expected_version":1}'))).toBe('401:UNAUTHENTICATED')
    expect(await code(issueVersion({ db }, ctx(), R, '{}'))).toBe('401:UNAUTHENTICATED')
    expect(await code(resolveChange({ db }, ctx(), O, 'CR-ABCDEF01', '{}'))).toBe('401:UNAUTHENTICATED')
    expect(calls).toEqual([])
  })

  it('lists with bound paging, getting one with a malformed code is NOT_FOUND without a query, unknown actions are NOT_FOUND', async () => {
    const { db, calls } = fake({ admin_order_list: { ok: true, total: 2, items: [{ code: O }] }, admin_order_get: { ok: true, order: { code: O } } })
    const out = await listOrders({ db }, ctx('admin'), JSON.stringify({ status: 'new', page: 3, limit: 5 }))
    expect(out.body).toEqual({ data: { items: [{ code: O }], total: 2, page: 3, limit: 5 } })
    expect(calls[1].params).toEqual(['new', 5, 10])
    expect(await code(listOrders({ db }, ctx('admin'), '{"q":"0901"}'))).toBe('400:VALIDATION_FAILED')
    expect(await code(getOrder({ db }, ctx('admin'), "DH-1'; drop table x;--"))).toBe('404:NOT_FOUND')
    expect((await getOrder({ db }, ctx('admin'), O)).body).toEqual({ data: { code: O } })
    expect(await code(orderAction({ db }, ctx('admin'), O, 'nope', '{}'))).toBe('404:NOT_FOUND')
  })

  it('fee confirmation: strict input, staff reference passed, one audit row in the same transaction without free text', async () => {
    const { db, calls } = fake({ admin_order_confirm_fees: { ok: true, order: { code: O }, version: 4 } })
    const out = await orderAction({ db }, ctx('admin'), O, 'fees', '{"feesVnd":150000,"expected_version":3}')
    expect(out.body).toEqual({ data: { order: { code: O }, version: 4 } })
    expect(calls.map((c) => c.sql.split('(')[0])).toEqual(['begin', 'select dpg_txn.admin_order_confirm_fees', expect.stringContaining('insert into dpg_app.audit_logs'), 'commit'])
    expect(calls[1].params).toEqual([O, 150000, 3, 'u7'])
    expect(calls[1].sql).toContain('$2::bigint')
    expect(JSON.parse(String(calls[2].params[2]))).toMatchObject({ code: O, feesVnd: 150000 })
    expect(await code(orderAction({ db }, ctx('admin'), O, 'fees', '{"feesVnd":-1,"expected_version":3}'))).toBe('400:VALIDATION_FAILED')
    expect(await code(orderAction({ db }, ctx('admin'), O, 'fees', '{"feesVnd":1,"expected_version":3,"extra":1}'))).toBe('400:VALIDATION_FAILED')
  })

  it('the payment proof reference and note text stay out of the audit row', async () => {
    const { db, calls } = fake({ admin_order_record_payment: { ok: true, order: {}, version: 2 }, admin_order_add_note: { ok: true, version: 2 } })
    expect(await code(orderAction({ db }, ctx('admin'), O, 'payments', '{"method":"transfer","amountVnd":1000,"proofRef":"SECRET-REF-1","expected_version":1}'))).toBe('400:VALIDATION_FAILED')
    await orderAction({ db }, ctx('admin'), O, 'payments', '{"method":"transfer","amountVnd":1000,"proofRef":"SECRET-REF-1","expected_version":1,"instructionId":"182f36d3-2c95-4946-8d8c-a6b463a42080","receivedAt":"2026-12-10T09:10:00Z"}')
    expect(await code(orderAction({ db }, ctx('admin'), O, 'status', '{"status":"cancelled","expected_version":1}'))).toBe('400:VALIDATION_FAILED')
    await orderAction({ db }, ctx('admin'), O, 'note', '{"note":"gọi khách 0901234567","expected_version":2}')
    const audits = calls.filter((c) => c.sql.includes('audit_logs')).map((c) => String(c.params[2]))
    expect(audits).toHaveLength(2)
    for (const a of audits) { expect(a).not.toContain('SECRET-REF-1'); expect(a).not.toContain('0901234567') }
  })

  it('maps function refusals and a missing schema to stable errors; messages from the database never reach the client', async () => {
    for (const [fnCode, expected] of [['VERSION_CONFLICT', '409:VERSION_CONFLICT'], ['STATE_NOT_ALLOWED', '409:STATE_NOT_ALLOWED'], ['COSTS_NOT_CONFIRMED', '409:COSTS_NOT_CONFIRMED'], ['NOT_FOUND_ADMIN', '404:NOT_FOUND'], ['WHATEVER', '500:INTERNAL']] as const) {
      const { db } = fake({ admin_order_issue_instruction: { ok: false, code: fnCode } })
      expect(await code(orderAction({ db }, ctx('admin'), O, 'instruction', '{"method":"transfer","expected_version":1}'))).toBe(expected)
    }
    const missing = fake({}, '42P01')
    expect(await code(orderAction({ db: missing.db }, ctx('admin'), O, 'status', '{"status":"processing","expected_version":1}'))).toBe('503:COMMERCE_NOT_READY')
  })

  it('issues a quote version with strict lines; withdraw and external acceptance validate evidence; events use fixed kinds', async () => {
    const { db, calls } = fake({ admin_rfq_issue_version: { ok: true, version: 1, rfqVersion: 3 }, admin_rfq_withdraw_version: { ok: true, rfqVersion: 4 }, admin_rfq_external_acceptance: { ok: true, recognized: false, order: { code: O } }, admin_event_append: { ok: true, version: 5 } })
    const issue = { lines: [{ sku: '12', qty: 2, unitVnd: 1000000 }], discountVnd: 0, fees: { state: 'none' }, terms: 'Điều khoản', expected_version: 2, expiresAt: new Date(Date.now() + 86_400_000).toISOString() }
    expect(await code(issueVersion({ db }, ctx('admin'), R, JSON.stringify({ ...issue, expiresAt: null })))).toBe('400:VALIDATION_FAILED')
    expect(await code(issueVersion({ db }, ctx('admin'), R, JSON.stringify({ ...issue, expiresAt: '2000-01-01T00:00:00Z' })))).toBe('400:VALIDATION_FAILED')
    expect((await issueVersion({ db }, ctx('admin'), R, JSON.stringify(issue))).status).toBe(201)
    expect(calls.find((c) => c.sql.includes('admin_rfq_issue_version'))!.params.slice(2, 4)).toEqual([0, 'none'])
    expect(await code(issueVersion({ db }, ctx('admin'), R, JSON.stringify({ ...issue, lines: [{ sku: '12', qty: 0, unitVnd: 1 }] })))).toBe('400:VALIDATION_FAILED')
    expect(await code(issueVersion({ db }, ctx('admin'), R, JSON.stringify({ ...issue, fees: { state: 'pending' } })))).toBe('400:VALIDATION_FAILED')
    expect(calls.find((c) => c.sql.includes('admin_rfq_issue_version'))!.sql).toContain('$2::text::jsonb')   // never a bare ::jsonb on a string parameter (double JSON encoding in the driver)
    expect((await withdrawVersion({ db }, ctx('admin'), R, 1, '{"expected_version":3}')).body).toEqual({ data: { rfqVersion: 4 } })
    expect(await code(withdrawVersion({ db }, ctx('admin'), R, 0, '{"expected_version":3}'))).toBe('404:NOT_FOUND')
    const ext = await externalAcceptance({ db }, ctx('admin'), R, JSON.stringify({ version: 1, expected_version: 4, evidence: { channel: 'phone', recordedAt: '2026-12-10T10:00:00+07:00', reference: 'call-77' } }))
    expect(ext).toEqual({ status: 201, body: { data: { order: { code: O }, recognized: false } } })
    expect(await code(externalAcceptance({ db }, ctx('admin'), R, JSON.stringify({ version: 1, expected_version: 4, evidence: { channel: 'phone' } })))).toBe('400:VALIDATION_FAILED')
    expect((await rfqEvent({ db }, ctx('admin'), R, '{"kind":"negotiation_note","message":"ok","expected_version":4}')).status).toBe(201)
    expect(await code(rfqEvent({ db }, ctx('admin'), R, '{"kind":"anything","message":"ok","expected_version":4}'))).toBe('400:VALIDATION_FAILED')
  })

  it('resolves a change request with an optional proposal; unknown resolution is refused', async () => {
    const { db, calls } = fake({ admin_change_resolve: { ok: true, order: {}, changeRequest: { ref: 'CR-ABCDEF01' }, version: 6 } })
    const out = await resolveChange({ db }, ctx('admin'), O, 'CR-ABCDEF01', JSON.stringify({ resolution: 'propose', expected_version: 5, proposal: { lines: [{ sku: '12', qty: 1, unitSellingVnd: 900000 }], fees: { state: 'none' } } }))
    expect(out.status).toBe(200)
    expect(calls.find((c) => c.sql.includes('admin_change_resolve'))!.params[2]).toBe('propose')
    expect(calls.find((c) => c.sql.includes('admin_change_resolve'))!.sql).toContain('$5::text::jsonb')
    expect(await code(resolveChange({ db }, ctx('admin'), O, 'CR-ABCDEF01', '{"resolution":"approve","expected_version":5}'))).toBe('400:VALIDATION_FAILED')
    expect(await code(resolveChange({ db }, ctx('admin'), O, 'CR-xyz', '{"resolution":"reject","expected_version":5}'))).toBe('404:NOT_FOUND')
  })
})
