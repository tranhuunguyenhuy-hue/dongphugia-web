import assert from 'node:assert/strict'
import catalogueHandlers from '../../supabase/functions/admin-api/catalogue-handlers.ts'
import salesHandlers from '../../supabase/functions/admin-api/sales-handlers.ts'

const { listExceptions } = catalogueHandlers
const { getSales, setSalesStatus } = salesHandlers

const actor = (role, userId) => ({
  ip: '127.0.0.1', request_id: 'p05-m2-test',
  ...(role ? { session: { role, userId, sessionId: 1, email: 'fixture@example.invalid', name: 'Fixture' } } : {}),
})
let record = { id: 1, assigned_to: 2, version: 1, status: 'new' }
let inside = false
const writes = []
const db = {
  async transaction(fn) {
    inside = true
    try { return await fn(db) }
    finally { inside = false }
  },
  async query(sql, parameters) {
    if (sql.includes('from dpg_commerce.orders ')) return [{ ...record }]
    if (/^(select line_no|select actor|select name)/.test(sql)) return []
    assert.equal(inside, true)
    if (sql.startsWith('update dpg_commerce.orders')) {
      if (record.status === 'new' && parameters[1] !== 'processing') throw Error('COMMERCE_STATUS_TRANSITION_INVALID')
      record = { ...record, status: parameters[1], version: record.version + 1 }
      writes.push('order')
      return [{ id: record.id }]
    }
    if (sql.startsWith('insert into dpg_commerce.events')) writes.push('event')
    else if (sql.startsWith('insert into dpg_app.audit_logs')) writes.push('audit')
    else assert.fail('Unexpected DB call: ' + sql)
    return []
  },
}
const deps = { db }
const fault = (status, code) => error => error.status === status && error.code === code
const status = (next, version) => JSON.stringify({ status: next, expected_version: version })
await assert.rejects(() => listExceptions(deps, actor(), new URLSearchParams()), fault(401, 'UNAUTHENTICATED'))
await assert.rejects(() => listExceptions(deps, actor('sale', 2), new URLSearchParams()), fault(403, 'FORBIDDEN'))
await assert.rejects(() => getSales(deps, actor('sale', 3), 'orders', 1), fault(404, 'NOT_FOUND'))
assert.equal((await getSales(deps, actor('sale', 2), 'orders', 1)).status, 200)
await assert.rejects(() => setSalesStatus(deps, actor('sale', 2), 'orders', 1, status('cancelled', 1)), fault(403, 'FORBIDDEN'))
await assert.rejects(() => setSalesStatus(deps, actor('admin', 1), 'orders', 1, status('done', 1)), fault(409, 'STATUS_TRANSITION_INVALID'))
assert.equal((await setSalesStatus(deps, actor('sale', 2), 'orders', 1, status('processing', 1))).body.data.status, 'processing')
await assert.rejects(() => setSalesStatus(deps, actor('sale', 2), 'orders', 1, status('done', 1)), fault(409, 'VERSION_CONFLICT'))
assert.deepEqual(writes, ['order', 'event', 'audit'])
console.log('PASS M2.4 actual Admin API handlers against inert DB seam: session, roles, assignment, version, status, audit')
