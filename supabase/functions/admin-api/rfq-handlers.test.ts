// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { ApiError, type Context, type Db } from './core.ts'
import type { AdminRole } from './permissions.ts'
import { addRfqNote, getRfq, listRfqs, setRfqStatus } from './rfq-handlers.ts'

// ADM-COM-01 slice (#703): handler contract against a recording fake. The database functions themselves (version check, status graph, immutability, EXECUTE-only)
// are covered against a real PostgreSQL in scripts/commerce/dpg-txn.integration.test.mjs.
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

describe('RFQ staff inbox handlers', () => {
  it('requires a session and the quotes permission before any database call', async () => {
    const { db, calls } = fake()
    expect(await code(listRfqs({ db }, ctx(), '{}'))).toBe('401:UNAUTHENTICATED')
    expect(await code(getRfq({ db }, ctx(), 'BG-ABCDEF0123'))).toBe('401:UNAUTHENTICATED')
    expect(await code(setRfqStatus({ db }, ctx(), 'BG-ABCDEF0123', '{"status":"processing","version":1}'))).toBe('401:UNAUTHENTICATED')
    expect(await code(addRfqNote({ db }, ctx(), 'BG-ABCDEF0123', '{"note":"x","version":1}'))).toBe('401:UNAUTHENTICATED')
    expect(calls).toEqual([])
  })

  it('lists inside one transaction with bound parameters, and never accepts unknown input', async () => {
    const { db, calls } = fake({ 'admin_rfq_list': { ok: true, total: 3, items: [{ code: 'BG-1' }] } })
    const out = await listRfqs({ db }, ctx('admin'), JSON.stringify({ status: 'new', page: 2, limit: 10 }))
    expect(out.body).toEqual({ data: { items: [{ code: 'BG-1' }], total: 3, page: 2, limit: 10 } })
    expect(calls.map((c) => c.sql.split('(')[0].replace(/ as r$/, ''))).toEqual(['begin', 'select dpg_txn.admin_rfq_list', 'commit'])
    expect(calls[1].params).toEqual(['new', 10, 10])
    expect(await code(listRfqs({ db }, ctx('admin'), '{"status":"paid"}'))).toBe('400:VALIDATION_FAILED')
    expect(await code(listRfqs({ db }, ctx('admin'), '{"q":"0901"}'))).toBe('400:VALIDATION_FAILED')
    expect(await code(listRfqs({ db }, ctx('admin'), '{"limit":500}'))).toBe('400:VALIDATION_FAILED')
  })

  it('reads one RFQ by code; a malformed code is NOT_FOUND without touching the database; an unknown one maps to 404', async () => {
    const { db, calls } = fake({ 'admin_rfq_get': { ok: false, code: 'NOT_FOUND_ADMIN' } })
    expect(await code(getRfq({ db }, ctx('admin'), "BG-1'; drop table x;--"))).toBe('404:NOT_FOUND')
    expect(calls).toEqual([])
    expect(await code(getRfq({ db }, ctx('admin'), 'BG-FFFFFFFFFF'))).toBe('404:NOT_FOUND')
    const ok = fake({ 'admin_rfq_get': { ok: true, rfq: { code: 'BG-FFFFFFFFFF', lines: [] } } })
    expect((await getRfq({ db: ok.db }, ctx('sale_manager'), 'BG-FFFFFFFFFF')).body).toEqual({ data: { code: 'BG-FFFFFFFFFF', lines: [] } })
  })

  it('status change: passes the staff reference, writes one audit row in the same transaction, maps conflicts and illegal transitions', async () => {
    const { db, calls } = fake({ 'admin_rfq_set_status': { ok: true, status: 'processing', version: 2 } })
    const out = await setRfqStatus({ db }, ctx('admin'), 'BG-ABCDEF0123', '{"status":"processing","version":1}')
    expect(out.body).toEqual({ data: { status: 'processing', version: 2 } })
    expect(calls[1].params).toEqual(['BG-ABCDEF0123', 'processing', 1, 'u7'])
    const audit = calls[2]
    expect(audit.sql).toMatch(/insert into dpg_app\.audit_logs/); expect(audit.params[0]).toBe(7); expect(audit.params[1]).toBe('rfq.status')
    expect(JSON.parse(String(audit.params[2]))).toMatchObject({ code: 'BG-ABCDEF0123', status: 'processing', version: 2 })
    expect(calls.at(-1)?.sql).toBe('commit')
    expect(await code(setRfqStatus({ db }, ctx('admin'), 'BG-ABCDEF0123', '{"status":"new","version":1}'))).toBe('400:VALIDATION_FAILED')
    expect(await code(setRfqStatus({ db }, ctx('admin'), 'BG-ABCDEF0123', '{"status":"done"}'))).toBe('400:VALIDATION_FAILED')
    const conflict = fake({ 'admin_rfq_set_status': { ok: false, code: 'VERSION_CONFLICT' } })
    expect(await code(setRfqStatus({ db: conflict.db }, ctx('admin'), 'BG-ABCDEF0123', '{"status":"done","version":9}'))).toBe('409:VERSION_CONFLICT')
    expect(conflict.calls.some((c) => c.sql.includes('audit_logs'))).toBe(false)   // nothing changed, nothing audited
    const illegal = fake({ 'admin_rfq_set_status': { ok: false, code: 'VALIDATION_FAILED' } })
    expect(await code(setRfqStatus({ db: illegal.db }, ctx('admin'), 'BG-ABCDEF0123', '{"status":"done","version":1}'))).toBe('400:VALIDATION_FAILED')
  })

  it('note: trimmed text up to 1500 chars; the audit row never carries the note text', async () => {
    const { db, calls } = fake({ 'admin_rfq_add_note': { ok: true, version: 4 } })
    const out = await addRfqNote({ db }, ctx('admin'), 'BG-ABCDEF0123', JSON.stringify({ note: '  Khách quen, gọi lại  ', version: 3 }))
    expect(out.body).toEqual({ data: { version: 4 } })
    expect(calls[1].params).toEqual(['BG-ABCDEF0123', 'Khách quen, gọi lại', 3, 'u7'])
    expect(JSON.stringify(calls[2].params)).not.toContain('Khách quen')
    expect(await code(addRfqNote({ db }, ctx('admin'), 'BG-ABCDEF0123', JSON.stringify({ note: '   ', version: 3 })))).toBe('400:VALIDATION_FAILED')
    expect(await code(addRfqNote({ db }, ctx('admin'), 'BG-ABCDEF0123', JSON.stringify({ note: 'x'.repeat(1501), version: 3 })))).toBe('400:VALIDATION_FAILED')
  })

  it('answers 503 COMMERCE_NOT_READY (never a 500) until the TEST plan is applied or the role grant is missing', async () => {
    for (const sqlstate of ['42P01', '3F000', '42501', '42883']) {
      const { db } = fake({}, sqlstate)
      expect(await code(listRfqs({ db }, ctx('admin'), '{}'))).toBe('503:COMMERCE_NOT_READY')
    }
    const { db } = fake({}, '08006')
    expect(await code(listRfqs({ db }, ctx('admin'), '{}'))).toMatch(/^ERR:/)
  })
})
