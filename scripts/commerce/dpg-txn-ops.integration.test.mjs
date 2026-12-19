// @vitest-environment node
// #704 slices 2-4: plan `test-commerce-ops` on top of the foundation and orders plans, against a REAL PostgreSQL with a synthetic catalogue.
// Staff operations on orders, the quote lifecycle (immutable versions, one accept-enabled version, conversion to ONE order, evidence, races), change/cancel requests with exact-terms consent,
// authorization boundaries (EXECUTE-only, generic denial), immutability and the plan steps' own pre/post/rollback.
import { readFileSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const URL_ENV = process.env.POSTGRES_COMMERCE_INTEGRATION_URL || process.env.POSTGRES_SNAPSHOT_INTEGRATION_URL
const run = URL_ENV ? describe : describe.skip
const A = 'release/plans/test-commerce-foundation/', B = 'release/plans/test-commerce-orders/', C = 'release/plans/test-commerce-ops/'
const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const sha = (t) => createHash('sha256').update(t).digest()
const digestOf = (lines, merch, vouch) => createHash('sha256').update('v1|' + [...lines].sort((a, b) => a[0] - b[0]).map((l) => l.join(':')).join(',') + `|${merch}:${vouch}:${merch - vouch}`).digest('hex')
let seq = 0
const contact = () => ({ name: 'Nguyen Van A', phone: `0966${String(++seq).padStart(6, '0')}`, address: '12 Le Loi, Quan 1, TP HCM', email: 'a@example.test' })
const ST = 'staff-7'

run('dpg_txn · staff operations, quotes and change requests (real PostgreSQL)', () => {
  const dbName = `dpg_ops_${randomUUID().replaceAll('-', '').slice(0, 12)}`
  let admin, pool, db, lock
  const q = async (sql, params = []) => (await db.query(sql, params)).rows
  const as = async (role, sql, params = []) => {
    const c = await pool.connect()
    try { await c.query('begin'); await c.query(`set local role ${role}`); const r = await c.query(sql, params); await c.query('commit'); return r.rows[0]?.r } catch (e) { await c.query('rollback').catch(() => {}); throw e } finally { c.release() }
  }
  let ipSeq = 0
  const ip = () => createHash('sha256').update(`ops-ip-${++ipSeq}`).digest('hex')
  const cust = (fn, args, types = '') => as('dpg_txn_intake', `select dpg_txn.${fn}(${args.map((_, i) => `$${i + 1}${types.split(',')[i] ? '::' + types.split(',')[i] : ''}`).join(', ')}) r`, args)
  const staff = (fn, args, types = '') => as('dpg_admin_api_test', `select dpg_txn.${fn}(${args.map((_, i) => `$${i + 1}${types.split(',')[i] ? '::' + types.split(',')[i] : ''}`).join(', ')}) r`, args)
  const boot = (t) => cust('session_bootstrap', [sha(t)])
  const tok = (t) => sha(t)
  const newOrder = async (t, lines = [{ sku: '1002', qty: 1 }], merch = 1972800, vouch = 0, extra = {}) => {
    const input = { attemptId: `att-${String(++seq).padStart(8, '0')}`, origin: 'cart', contact: contact(), lines, expected: { termsDigest: digestOf(lines.map((l) => [Number(l.sku), l.qty, l.sku === '1002' ? 1972800 : 6009000, l.sku === '1001' ? 801200 : 0]), merch, vouch) }, ...extra }
    const r = await cust('order_submit', [tok(t), `key-ord-${String(++seq).padStart(8, '0')}`, ip(), JSON.stringify(input)], 'bytea,text,text,jsonb')
    expect(r.ok, JSON.stringify(r)).toBe(true); return r.order
  }
  const newRfq = async (t, lines = [{ sku: '1004', qty: 2 }, { sku: '1002', qty: 1 }]) => {
    const r = await cust('rfq_submit', [tok(t), `key-rfq-${String(++seq).padStart(8, '0')}`, ip(), JSON.stringify({ attemptId: `att-${String(++seq).padStart(8, '0')}`, contact: { name: 'Nguyen Van B', phone: `0955${String(++seq).padStart(6, '0')}` }, lines })], 'bytea,text,text,jsonb')
    expect(r.ok, JSON.stringify(r)).toBe(true); return r.rfq
  }
  const adminOrder = async (code) => (await staff('admin_order_get', [code])).order
  const issue = (code, ver, over = {}) => staff('admin_rfq_issue_version', [code, JSON.stringify(over.lines ?? [{ sku: '1004', qty: 2, unitVnd: 900000 }, { sku: '1002', qty: 1, unitVnd: 1500000 }]), over.discount ?? 100000, over.fees ?? 'confirmed', over.feesVnd === undefined ? 200000 : over.feesVnd, over.expires ?? null, over.terms ?? 'Giao trong 7 ngày', ver, ST], 'text,jsonb,bigint,text,bigint,timestamptz,text,integer,text')
  const rfqVer = async (code) => (await staff('admin_rfq_get', [code])).rfq.version
  const accept = (t, code, v, key) => cust('quote_decide', [tok(t), key, code, v, true], 'bytea,text,text,integer,boolean')
  const decline = (t, code, v, key) => cust('quote_decide', [tok(t), key, code, v, false], 'bytea,text,text,integer,boolean')

  beforeAll(async () => {
    lock = new pg.Client({ connectionString: URL_ENV }); await lock.connect(); await lock.query("select pg_advisory_lock(hashtext('dpg-ca-cluster-roles'))"); await lock.query('select pg_advisory_lock(70400001)') // the catalogue suites hold the same cluster-role lock: their baseline fingerprint covers every role
    admin = new pg.Client({ connectionString: URL_ENV }); await admin.connect()
    await admin.query(`create database ${dbName}`)
    const u = new URL(URL_ENV); u.pathname = `/${dbName}`
    pool = new pg.Pool({ connectionString: u.toString(), max: 8 }); db = pool; pool.on('error', () => {}) // teardown: DROP DATABASE … WITH (FORCE) can reach a pooled client while pool.end() is closing it; an idle-client error is not a test failure (query errors still reject)
    await db.query(read('tests/commerce/mock-catalog.sql'))
    for (const f of [`${A}001-objects.sql`, `${A}003-open-gate.sql`, `${B}001-orders.sql`]) await db.query(read(f))
    await db.query("do $$ begin if not exists (select 1 from pg_roles where rolname = 'dpg_admin_api_test') then create role dpg_admin_api_test nologin; end if; end $$")
    for (const t of ['tok-A', 'tok-B', 'tok-C']) await boot(t)
  }, 60_000)
  afterAll(async () => {
    await pool?.end()
    await admin?.query(`drop database if exists ${dbName} with (force)`).catch(() => {})
    for (const r of ['dpg_txn_intake', 'dpg_txn_staff', 'dpg_order_intake_login', 'dpg_commerce_intake', 'dpg_order_intake', 'dpg_admin_m3_test', 'dpg_public_m3_test', 'dpg_admin_api_test']) await admin?.query(`drop role if exists ${r}`).catch(() => {})
    await admin?.end(); await lock?.end()
  })

  it('plan steps: pre true / post false before; apply; post true / pre false after (not re-appliable)', async () => {
    const ok = async (f) => (await db.query(read(`${C}${f}`))).rows[0].ok
    expect(await ok('001-ops-schema.pre.sql')).toBe(true); expect(await ok('001-ops-schema.post.sql')).toBe(false)
    await db.query(read(`${C}001-ops-schema.sql`))
    expect(await ok('001-ops-schema.post.sql')).toBe(true); expect(await ok('001-ops-schema.pre.sql')).toBe(false)
    expect(await ok('002-ops-functions.pre.sql')).toBe(true); expect(await ok('002-ops-functions.post.sql')).toBe(false)
    await db.query(read(`${C}002-ops-functions.sql`))
    expect(await ok('002-ops-functions.post.sql')).toBe(true); expect(await ok('002-ops-functions.pre.sql')).toBe(false)
    expect(await ok('003-submissions-fix.pre.sql')).toBe(true); expect(await ok('003-submissions-fix.post.sql')).toBe(false)
    await db.query(read(`${C}003-submissions-fix.sql`))
    expect(await ok('003-submissions-fix.post.sql')).toBe(true); expect(await ok('003-submissions-fix.pre.sql')).toBe(false)
    // earlier plans' postchecks that are monotonic still hold (orders post asserts an exact intake set, so it is frozen like the foundation's)
    expect((await db.query(read(`${B}001-orders.pre.sql`))).rows[0].ok).toBe(false)
  })

  it('EXECUTE-only: customers reach only the customer functions, staff only admin_*; no table, no helper; PUBLIC nothing', async () => {
    for (const t of ['order_fee', 'payment_instruction', 'payment_record', 'fulfilment_event', 'quote_version', 'quote_version_line', 'quote_acceptance', 'change_request', 'order_revision'])
      for (const role of ['dpg_txn_intake', 'dpg_admin_api_test']) await expect(as(role, `select count(*) r from dpg_txn.${t}`)).rejects.toThrow(/permission denied/)
    await expect(as('dpg_txn_intake', "select dpg_txn.admin_order_list(null, 5, 0) r")).rejects.toThrow(/permission denied/)
    await expect(as('dpg_admin_api_test', "select dpg_txn.quote_decide(null, 'k', 'x', 1, true) r")).rejects.toThrow(/permission denied/)
    await expect(as('dpg_txn_intake', "select dpg_txn.ledger_begin('quote.accept', gen_random_uuid(), 'k', 'a', 'h') r")).rejects.toThrow(/permission denied/)
    await expect(as('dpg_txn_intake', "select dpg_txn.convert_quote(null, null, 'customer', null, null) r")).rejects.toThrow(/permission denied/)
  })

  it('S2 fees → instruction → payment → fulfilment: costs gate, optimistic version, proof before paid, one open instruction, cancel voids', async () => {
    const o = await newOrder('tok-A'); const code = o.code
    expect(o.fees).toEqual({ state: 'pending' }); expect(o.payableVnd).toBeNull()
    let v = (await adminOrder(code)).version
    expect(await staff('admin_order_issue_instruction', [code, v, ST])).toEqual({ ok: false, code: 'COSTS_NOT_CONFIRMED' })                   // no instruction before explicit fee confirmation
    expect(await staff('admin_order_record_payment', [code, 'transfer', 1972800, 'REF-1', v, ST])).toEqual({ ok: false, code: 'STATE_NOT_ALLOWED' })   // transfer without an open instruction
    expect(await staff('admin_order_confirm_fees', [code, 150000, v + 5, ST])).toEqual({ ok: false, code: 'VERSION_CONFLICT' })
    expect(await staff('admin_order_confirm_fees', [code, -1, v, ST])).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' })
    const conf = await staff('admin_order_confirm_fees', [code, 150000, v, ST]); expect(conf.ok).toBe(true)
    expect(conf.order).toMatchObject({ fees: { state: 'confirmed', vnd: 150000 }, payableVnd: 1972800 + 150000, payment: 'not_requested' })   // a voucher never discounts fees; payable only now
    v = conf.version
    expect(await staff('admin_order_confirm_fees', [code, 1, v, ST])).toEqual({ ok: false, code: 'STATE_NOT_ALLOWED' })                          // pending -> confirmed exactly once
    const ins = await staff('admin_order_issue_instruction', [code, v, ST]); expect(ins.ok).toBe(true); expect(ins.order.payment).toBe('awaiting'); expect(ins.order.paymentInstruction.method).toBe('transfer'); v = ins.version
    expect(await staff('admin_order_issue_instruction', [code, v, ST])).toEqual({ ok: false, code: 'STATE_NOT_ALLOWED' })                        // one open instruction only
    expect(await staff('admin_order_record_payment', [code, 'transfer', 2122800, '   ', v, ST])).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' })   // proof before paid
    const paid = await staff('admin_order_record_payment', [code, 'transfer', 2122800, 'BANK-REF-123', v, ST]); expect(paid.ok).toBe(true); expect(paid.order.payment).toBe('recorded'); v = paid.version
    expect(await staff('admin_order_record_payment', [code, 'cod', 1, 'X', v, ST])).toEqual({ ok: false, code: 'STATE_NOT_ALLOWED' })
    const ful = await staff('admin_order_record_fulfilment', [code, 'in_progress', 'Đang chuẩn bị hàng', v, ST]); expect(ful.ok).toBe(true); expect(ful.order.fulfilment).toBe('in_progress')
    const got = await adminOrder(code)
    expect(got.payments).toHaveLength(1); expect(got.payments[0]).toMatchObject({ method: 'transfer', amountVnd: 2122800, proofRef: 'BANK-REF-123' }); expect(got.fulfilments).toHaveLength(1)
    expect(got.contact).toMatchObject({ phone: expect.stringMatching(/^0966/), address: '12 Le Loi, Quan 1, TP HCM' })
    const customerView = (await cust('order_read', [tok('tok-A'), code], 'bytea,text')).order
    expect(JSON.stringify(customerView)).not.toMatch(/BANK-REF|Le Loi|0966|a@example|staff-7/)                                                     // proof, contact and staff reference stay staff-side
    expect(customerView.payment).toBe('recorded'); expect(customerView.history.map((h) => h.kind)).toEqual(['submitted', 'fees_confirmed', 'payment_instruction_issued', 'payment_recorded', 'fulfilment_recorded'])
  })

  it('S2 cancel voids the open instruction and moves payment back; COD is recorded from collection evidence without any instruction; append-only rows refuse edits', async () => {
    const o = await newOrder('tok-A'); let v = (await adminOrder(o.code)).version
    v = (await staff('admin_order_confirm_fees', [o.code, 0, v, ST])).version
    v = (await staff('admin_order_issue_instruction', [o.code, v, ST])).version
    const c = await staff('admin_order_set_status', [o.code, 'cancelled', v, ST]); expect(c.ok).toBe(true)
    const after = await adminOrder(o.code); expect(after).toMatchObject({ status: 'cancelled', payment: 'not_requested' }); expect(after.paymentInstruction).toBeNull()
    expect(await staff('admin_order_issue_instruction', [o.code, c.version, ST])).toEqual({ ok: false, code: 'ORDER_CANCELLED' })
    const o2 = await newOrder('tok-A'); let v2 = (await adminOrder(o2.code)).version
    const cod = await staff('admin_order_record_payment', [o2.code, 'cod', 1972800, 'COLLECTED-2026-12-10', v2, ST]); expect(cod.ok).toBe(true); expect(cod.order.payment).toBe('recorded')
    for (const sql of ['update dpg_txn.payment_record set amount_vnd = 1', 'delete from dpg_txn.payment_record', 'update dpg_txn.fulfilment_event set note = null', 'delete from dpg_txn.order_fee']) await expect(db.query(sql), sql).rejects.toThrow(/DPG_TXN_IMMUTABLE/)
    // a quote-converted order has no address until staff record it; completeness is then checked by the instruction
  })

  it('S3 issue → customer sees the version → accept converts to ONE order at the exact terms (negotiated unit prices, discount, fees; NO voucher); replay returns the same order', async () => {
    const rfq = await newRfq('tok-A'); let v = await rfqVer(rfq.code)
    expect(await issue(rfq.code, v, { fees: 'none', feesVnd: 5 })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' })                      // pending/inconsistent fees can never be issued
    expect(await issue(rfq.code, v, { discount: 99999999 })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' })
    expect(await issue(rfq.code, v, { expires: '2020-01-01T00:00:00Z' })).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' })
    expect(await issue(rfq.code, v + 3)).toEqual({ ok: false, code: 'VERSION_CONFLICT' })
    const i1 = await issue(rfq.code, v); expect(i1).toMatchObject({ ok: true, version: 1 }); v = i1.rfqVersion
    const seen = (await cust('rfq_read', [tok('tok-A'), rfq.code], 'bytea,text')).rfq
    expect(seen.currentVersion).toBe(1); expect(seen.offer).toBe('quoted'); expect(seen.versions[0]).toMatchObject({ version: 1, state: 'issued', subtotalVnd: 2 * 900000 + 1500000, discountVnd: 100000, totalVnd: 2 * 900000 + 1500000 - 100000 + 200000, fees: { state: 'confirmed', vnd: 200000 } })
    expect(JSON.stringify(seen)).not.toMatch(/staff-7|0955|internal/)
    expect(await accept('tok-B', rfq.code, 1, 'key-acc-0000001')).toEqual({ ok: false, code: 'NOT_FOUND_OR_DENIED' })                           // another principal: generic denial
    const acc = await accept('tok-A', rfq.code, 1, 'key-acc-0000002')
    expect(acc).toMatchObject({ ok: true, replayed: false, order: { origin: 'quote', status: 'new', merchandiseVnd: 3300000, voucherVnd: 0, discountVnd: 100000, netVnd: 3200000, fees: { state: 'confirmed', vnd: 200000 }, payableVnd: 3400000 } })
    expect(acc.order.lines.map((l) => [l.sku, l.qty, l.unitSellingVnd])).toEqual([['1002', 1, 1500000], ['1004', 2, 900000]])   // the unpriced SKU converts at the negotiated price (never retail, never 0)
    expect(JSON.stringify(acc.order)).not.toMatch(/unitVoucherVnd":[1-9]/)
    expect(await accept('tok-A', rfq.code, 1, 'key-acc-0000002')).toMatchObject({ ok: true, replayed: true, order: { code: acc.order.code } })   // authorized replay
    expect(await accept('tok-A', rfq.code, 1, 'key-acc-0000003')).toEqual({ ok: false, code: 'OFFER_ACCEPTED' })                                // a different key after conversion
    expect(await accept('tok-B', rfq.code, 1, 'key-acc-0000002')).toEqual({ ok: false, code: 'NOT_FOUND_OR_DENIED' })                      // another principal replaying a key: the same generic denial as for an unknown RFQ
    expect((await cust('order_for_rfq', [tok('tok-A'), rfq.code], 'bytea,text')).order.code).toBe(acc.order.code)                              // COM-10 canonical lookup
    expect(await cust('order_for_rfq', [tok('tok-B'), rfq.code], 'bytea,text')).toEqual({ ok: false, code: 'NOT_FOUND_OR_DENIED' })
    expect((await cust('order_read', [tok('tok-A'), acc.order.code], 'bytea,text')).ok).toBe(true)                                              // the RFQ's principal reads the derived order
    expect(await issue(rfq.code, await rfqVer(rfq.code))).toEqual({ ok: false, code: 'RFQ_CLOSED' })                                           // nothing more can be issued after conversion
    expect(await q('select count(*)::int n from dpg_txn.purchase where source_rfq_id = (select id from dpg_txn.rfq where code = $1)', [rfq.code])).toEqual([{ n: 1 }])
  })

  it('S3 versions: replace keeps exactly one accept-enabled version; withdrawn/replaced/declined/expired offers cannot be accepted; decline is final', async () => {
    const rfq = await newRfq('tok-A'); let v = await rfqVer(rfq.code)
    v = (await issue(rfq.code, v)).rfqVersion
    const i2 = await issue(rfq.code, v, { discount: 0 }); expect(i2).toMatchObject({ ok: true, version: 2 }); v = i2.rfqVersion
    expect(await q("select count(*)::int n from dpg_txn.quote_version where rfq_id = (select id from dpg_txn.rfq where code = $1) and state = 'issued'", [rfq.code])).toEqual([{ n: 1 }])
    expect(await accept('tok-A', rfq.code, 1, 'key-acc-1000001')).toEqual({ ok: false, code: 'OFFER_REPLACED' })
    expect(await staff('admin_rfq_withdraw_version', [rfq.code, 1, null, v, ST], 'text,integer,text,integer,text')).toEqual({ ok: false, code: 'STATE_NOT_ALLOWED' })
    const w = await staff('admin_rfq_withdraw_version', [rfq.code, 2, 'Sai giá', v, ST], 'text,integer,text,integer,text'); expect(w.ok).toBe(true); v = w.rfqVersion
    expect(await accept('tok-A', rfq.code, 2, 'key-acc-1000002')).toEqual({ ok: false, code: 'OFFER_WITHDRAWN' })
    const i3 = await issue(rfq.code, v); v = i3.rfqVersion
    expect((await decline('tok-A', rfq.code, 3, 'key-dec-1000001')).ok).toBe(true)
    expect(await accept('tok-A', rfq.code, 3, 'key-acc-1000003')).toEqual({ ok: false, code: 'OFFER_DECLINED' })     // a declined version can never be accepted
    // immutability: issued content never changes
    for (const sql of ["update dpg_txn.quote_version set terms = 'x'", "update dpg_txn.quote_version set discount_vnd = 1", 'delete from dpg_txn.quote_version', 'update dpg_txn.quote_version_line set qty = 9']) await expect(db.query(sql), sql).rejects.toThrow(/DPG_TXN_IMMUTABLE/)
    // expiry is DERIVED from the clock at the decision, never stored
    const r2 = await newRfq('tok-A'); const soon = new Date(Date.now() + 1500).toISOString()
    const i = await issue(r2.code, await rfqVer(r2.code), { expires: soon }); expect(i.ok).toBe(true)
    expect((await cust('rfq_read', [tok('tok-A'), r2.code], 'bytea,text')).rfq.currentVersion).toBe(1)
    await new Promise((r) => setTimeout(r, 1800))
    expect(await accept('tok-A', r2.code, 1, 'key-acc-2000001')).toEqual({ ok: false, code: 'OFFER_EXPIRED' })
    const seen = (await cust('rfq_read', [tok('tok-A'), r2.code], 'bytea,text')).rfq; expect(seen.currentVersion).toBeNull(); expect(seen.versions[0].state).toBe('expired')
  })

  it('S3 race: accept and withdraw take the same RFQ lock — exactly one wins, never both', async () => {
    for (let n = 0; n < 4; n++) {
      const rfq = await newRfq('tok-A'); const v = await rfqVer(rfq.code); const i = await issue(rfq.code, v)
      const [a, w] = await Promise.all([accept('tok-A', rfq.code, 1, `key-race-${n}-0001`), staff('admin_rfq_withdraw_version', [rfq.code, 1, null, i.rfqVersion, ST], 'text,integer,text,integer,text')])
      expect([a.ok, w.ok].filter(Boolean)).toHaveLength(1)
      expect(await q('select count(*)::int n from dpg_txn.purchase where source_rfq_id = (select id from dpg_txn.rfq where code = $1)', [rfq.code])).toEqual([{ n: a.ok ? 1 : 0 }])
    }
    const rfq = await newRfq('tok-A'); const i = await issue(rfq.code, await rfqVer(rfq.code))
    const both = await Promise.all([accept('tok-A', rfq.code, 1, 'key-race-9-0001'), accept('tok-A', rfq.code, 1, 'key-race-9-0002')])
    expect(both.filter((x) => x.ok)).toHaveLength(1)                                                                                          // two keys, one order
    expect(await q('select count(*)::int n from dpg_txn.purchase where source_rfq_id = (select id from dpg_txn.rfq where code = $1)', [rfq.code])).toEqual([{ n: 1 }])
  })

  it('S3 staff-recorded acceptance needs the evidence of the actual customer for the exact version; recognized when already converted; fresh acceptance when closed', async () => {
    const rfq = await newRfq('tok-A'); let v = await rfqVer(rfq.code); const i = await issue(rfq.code, v); v = i.rfqVersion
    // the evidence time comes from the DATABASE clock (the function compares it with the offer's issue time and with now): a CI runner and its PostgreSQL container do not share a clock
    const dbNow = async () => (await q("select to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') t"))[0].t
    const ev = { channel: 'phone', reference: 'CALL-0098', recordedAt: await dbNow() }
    const ext = (e, ver = 1, rv = v) => staff('admin_rfq_external_acceptance', [rfq.code, ver, JSON.stringify(e), rv, ST], 'text,integer,jsonb,integer,text')
    for (const bad of [{}, { ...ev, channel: '' }, { ...ev, reference: '' }, { ...ev, recordedAt: 'yesterday' }, { ...ev, recordedAt: new Date(Date.now() + 3600e3).toISOString() }]) expect(await ext(bad)).toEqual({ ok: false, code: 'INCOMPLETE_EVIDENCE' })
    expect(await ext({ ...ev, recordedAt: '2020-01-01T00:00:00Z' })).toEqual({ ok: false, code: 'FRESH_ACCEPTANCE_REQUIRED' })               // evidence older than the offer is not valid acceptance
    const done = await ext(ev); expect(done).toMatchObject({ ok: true, recognized: false, order: { origin: 'quote' } })
    const again = await ext(ev, 1, done.rfqVersion); expect(again).toMatchObject({ ok: true, recognized: true, order: { code: done.order.code } }) // converged: nothing new recorded
    expect(await q('select count(*)::int n from dpg_txn.quote_acceptance where rfq_id = (select id from dpg_txn.rfq where code = $1)', [rfq.code])).toEqual([{ n: 1 }])
    expect((await ext(ev, 2, done.rfqVersion)).code).toBe('NOT_FOUND_ADMIN')
    const r2 = await newRfq('tok-A'); const i2 = await issue(r2.code, await rfqVer(r2.code)); await staff('admin_rfq_withdraw_version', [r2.code, 1, null, i2.rfqVersion, ST], 'text,integer,text,integer,text')
    expect(await staff('admin_rfq_external_acceptance', [r2.code, 1, JSON.stringify(ev), await rfqVer(r2.code), ST], 'text,integer,jsonb,integer,text')).toEqual({ ok: false, code: 'FRESH_ACCEPTANCE_REQUIRED' })
    // converted order has no address until staff record it; the transfer instruction then reports incomplete details
    const ord = done.order; let ov = (await adminOrder(ord.code)).version
    ov = (await staff('admin_order_set_status', [ord.code, 'processing', ov, ST])).version
    expect(await staff('admin_order_issue_instruction', [ord.code, ov, ST])).toEqual({ ok: false, code: 'FULFILMENT_DETAILS_INCOMPLETE' })       // fees were confirmed in the offer, details are not complete
    const det = await staff('admin_order_record_details', [ord.code, '56 Nguyen Hue, Quan 1, TP HCM', ov, ST]); expect(det.ok).toBe(true)
    expect((await staff('admin_order_issue_instruction', [ord.code, det.version, ST])).ok).toBe(true)
    expect(await staff('admin_order_record_details', [ord.code, '99 Other Street, Quan 2', det.version + 1, ST])).toEqual({ ok: false, code: 'STATE_NOT_ALLOWED' })   // a recorded address never changes in place
  })

  it('S3 adjustment request is history only (the issued version stays acceptable); staff answers append customer-visible history; closed after conversion', async () => {
    const rfq = await newRfq('tok-A'); let v = await rfqVer(rfq.code); v = (await issue(rfq.code, v)).rfqVersion
    const adj = await cust('rfq_adjust', [tok('tok-A'), 'key-adj-0000001', ip(), rfq.code, 'Xin giảm thêm giá, giao sớm'], 'bytea,text,text,text,text'); expect(adj).toMatchObject({ ok: true, replayed: false })
    expect(adj.rfq.history.map((h) => h.kind)).toContain('adjustment_requested'); expect(adj.rfq.currentVersion).toBe(1)                          // never edits, suspends or withdraws the issued version
    expect(await cust('rfq_adjust', [tok('tok-A'), 'key-adj-0000001', ip(), rfq.code, 'Xin giảm thêm giá, giao sớm'], 'bytea,text,text,text,text')).toMatchObject({ ok: true, replayed: true })
    expect(await cust('rfq_adjust', [tok('tok-A'), 'key-adj-0000001', ip(), rfq.code, 'Another text'], 'bytea,text,text,text,text')).toEqual({ ok: false, code: 'IDEMPOTENCY_KEY_REUSED' })
    expect(await cust('rfq_adjust', [tok('tok-A'), 'key-adj-0000002', ip(), rfq.code, '   '], 'bytea,text,text,text,text')).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' })
    expect(await cust('rfq_adjust', [tok('tok-B'), 'key-adj-0000003', ip(), rfq.code, 'hello'], 'bytea,text,text,text,text')).toEqual({ ok: false, code: 'NOT_FOUND_OR_DENIED' })
    const ans = await staff('admin_event_append', ['rfq', rfq.code, 'adjustment_answered', 'Đã nhận, sẽ gửi phiên bản mới', v, ST], 'text,text,text,text,integer,text'); expect(ans.ok).toBe(true)
    expect((await cust('rfq_read', [tok('tok-A'), rfq.code], 'bytea,text')).rfq.history.map((h) => h.kind)).toEqual(expect.arrayContaining(['adjustment_requested', 'adjustment_answered']))
    expect(JSON.stringify((await cust('rfq_read', [tok('tok-A'), rfq.code], 'bytea,text')).rfq)).not.toMatch(/Đã nhận|Xin giảm/)        // history shows kinds and times, message texts stay staff/customer-scoped
    await accept('tok-A', rfq.code, 1, 'key-acc-3000001')
    expect(await cust('rfq_adjust', [tok('tok-A'), 'key-adj-0000009', ip(), rfq.code, 'too late'], 'bytea,text,text,text,text')).toEqual({ ok: false, code: 'RFQ_CLOSED' })
  })

  it('S4 change/cancel: request records a wish and changes nothing; staff resolve by state (default deny); a proposal becomes a revision ONLY by exact-digest customer consent', async () => {
    const o = await newOrder('tok-A', [{ sku: '1002', qty: 2 }], 2 * 1972800, 0); const code = o.code
    const req = await cust('order_change_request', [tok('tok-A'), 'key-chg-0000001', ip(), code, 'change', 'Đổi sang 3 sản phẩm'], 'bytea,text,text,text,text,text')
    expect(req).toMatchObject({ ok: true, replayed: false, changeRequest: { kind: 'change', state: 'requested' }, order: { revision: 1, netVnd: 2 * 1972800 } })
    const ref = req.changeRequest.ref
    expect(await cust('order_change_request', [tok('tok-A'), 'key-chg-0000001', ip(), code, 'change', 'Đổi sang 3 sản phẩm'], 'bytea,text,text,text,text,text')).toMatchObject({ ok: true, replayed: true, changeRequest: { ref } })
    expect(await cust('order_change_request', [tok('tok-B'), 'key-chg-0000002', ip(), code, 'cancel', null], 'bytea,text,text,text,text,text')).toEqual({ ok: false, code: 'NOT_FOUND_OR_DENIED' })
    expect(await cust('order_change_request', [tok('tok-A'), 'key-chg-0000003', ip(), code, 'change', ''], 'bytea,text,text,text,text,text')).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' })
    let v = (await adminOrder(code)).version
    const prop = { lines: [{ sku: '1002', qty: 3, unitSellingVnd: 1900000 }], fees: { state: 'confirmed', vnd: 100000 } }
    expect(await staff('admin_change_resolve', [code, ref, 'propose', null, JSON.stringify({ lines: [] }), v, ST], 'text,text,text,text,jsonb,integer,text')).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' })
    const p1 = await staff('admin_change_resolve', [code, ref, 'propose', 'Giá mới theo số lượng', JSON.stringify(prop), v, ST], 'text,text,text,text,jsonb,integer,text'); expect(p1.ok).toBe(true); v = p1.version
    expect(p1.changeRequest).toMatchObject({ state: 'proposed', proposal: { merchandiseVnd: 5700000, netVnd: 5700000, payableVnd: 5800000, fees: { state: 'confirmed', vnd: 100000 } } })
    expect((await cust('order_read', [tok('tok-A'), code], 'bytea,text')).order).toMatchObject({ revision: 1, netVnd: 2 * 1972800 })        // staff NEVER edit committed terms
    const d1 = p1.changeRequest.proposal.termsDigest
    const p2 = await staff('admin_change_resolve', [code, ref, 'propose', 'Điều chỉnh', JSON.stringify({ ...prop, fees: { state: 'confirmed', vnd: 120000 } }), v, ST], 'text,text,text,text,jsonb,integer,text'); v = p2.version
    expect(p2.changeRequest.proposal.termsDigest).not.toBe(d1)                                                                              // a re-proposal replaces the previous one
    const dec = (token, key, digest, decision = 'consent') => cust('order_change_decision', [tok(token), key, code, ref, decision, digest], 'bytea,text,text,text,text,text')
    expect(await dec('tok-A', 'key-dec-0000001', d1)).toEqual({ ok: false, code: 'CONSENT_STALE' })                                          // the digest they were shown is no longer the current proposal
    expect(await dec('tok-A', 'key-dec-0000002', null)).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' })                                // consent REQUIRES the digest
    expect(await dec('tok-B', 'key-dec-0000003', p2.changeRequest.proposal.termsDigest)).toEqual({ ok: false, code: 'NOT_FOUND_OR_DENIED' })
    const ok = await dec('tok-A', 'key-dec-0000004', p2.changeRequest.proposal.termsDigest)
    expect(ok).toMatchObject({ ok: true, replayed: false, order: { revision: 2, merchandiseVnd: 5700000, netVnd: 5700000, fees: { state: 'confirmed', vnd: 120000 }, payableVnd: 5820000 }, changeRequest: { state: 'consented' } })
    expect(ok.order.lines.map((l) => [l.sku, l.qty, l.unitSellingVnd])).toEqual([['1002', 3, 1900000]])
    expect(await dec('tok-A', 'key-dec-0000004', p2.changeRequest.proposal.termsDigest)).toMatchObject({ ok: true, replayed: true, order: { revision: 2 } })
    expect(await q('select revision from dpg_txn.order_revision where purchase_id = (select id from dpg_txn.purchase where code = $1)', [code])).toEqual([{ revision: 2 }])
    expect(await q('select merchandise_vnd::int m, revision from dpg_txn.purchase where code = $1', [code])).toEqual([{ m: 2 * 1972800, revision: 2 }])   // revision 1 stays immutable in the snapshot
    await expect(db.query("update dpg_txn.purchase set merchandise_vnd = 1, net_vnd = 1 where code = $1", [code])).rejects.toThrow()
    expect(await dec('tok-A', 'key-dec-0000005', p2.changeRequest.proposal.termsDigest)).toEqual({ ok: false, code: 'STATE_NOT_ALLOWED' })    // already decided
  })

  it('S4 consent voids the previous revision instruction (no refund, nothing automatic); decline changes nothing; reject and cancel by state', async () => {
    const o = await newOrder('tok-A', [{ sku: '1002', qty: 1 }]); const code = o.code; let v = (await adminOrder(code)).version
    v = (await staff('admin_order_confirm_fees', [code, 0, v, ST])).version; v = (await staff('admin_order_issue_instruction', [code, v, ST])).version
    const r = await cust('order_change_request', [tok('tok-A'), 'key-chg-1000001', ip(), code, 'change', 'Đổi số lượng'], 'bytea,text,text,text,text,text'); const ref = r.changeRequest.ref
    const p = await staff('admin_change_resolve', [code, ref, 'propose', null, JSON.stringify({ lines: [{ sku: '1002', qty: 2, unitSellingVnd: 1972800 }], fees: { state: 'pending' } }), v, ST], 'text,text,text,text,jsonb,integer,text')
    expect(p.changeRequest.proposal.payableVnd).toBeUndefined()                                                                             // pending fees in a proposal: payable null, no instruction until confirmed
    const dd = await cust('order_change_decision', [tok('tok-A'), 'key-dec-1000001', code, ref, 'consent', p.changeRequest.proposal.termsDigest], 'bytea,text,text,text,text,text')
    expect(dd.order).toMatchObject({ revision: 2, payment: 'not_requested', fees: { state: 'pending' }, payableVnd: null }); expect(dd.order.paymentInstruction).toBeNull()
    expect(dd.order.history.map((h) => h.kind)).toContain('payment_instruction_voided')
    // decline
    const r2 = await cust('order_change_request', [tok('tok-A'), 'key-chg-1000002', ip(), code, 'change', 'Lại đổi'], 'bytea,text,text,text,text,text'); const v2 = (await adminOrder(code)).version
    const p2 = await staff('admin_change_resolve', [code, r2.changeRequest.ref, 'propose', null, JSON.stringify({ lines: [{ sku: '1002', qty: 5, unitSellingVnd: 1900000 }], fees: { state: 'none' } }), v2, ST], 'text,text,text,text,jsonb,integer,text')
    const dc = await cust('order_change_decision', [tok('tok-A'), 'key-dec-1000002', code, r2.changeRequest.ref, 'decline', null], 'bytea,text,text,text,text,text'); expect(dc).toMatchObject({ ok: true, changeRequest: { state: 'declined' }, order: { revision: 2 } })
    // reject
    const r3 = await cust('order_change_request', [tok('tok-A'), 'key-chg-1000003', ip(), code, 'change', 'Đổi nữa'], 'bytea,text,text,text,text,text')
    const rej = await staff('admin_change_resolve', [code, r3.changeRequest.ref, 'reject', 'Không đổi được', null, p2.version, ST], 'text,text,text,text,jsonb,integer,text'); expect(rej.ok).toBe(true); expect(rej.changeRequest.state).toBe('rejected')
    expect(await staff('admin_change_resolve', [code, r3.changeRequest.ref, 'reject', null, null, rej.version, ST], 'text,text,text,text,jsonb,integer,text')).toEqual({ ok: false, code: 'STATE_NOT_ALLOWED' })   // decided requests are final
    // cancel: allowed by state (default deny); after payment is recorded it is refused
    const o3 = await newOrder('tok-A'); let w = (await adminOrder(o3.code)).version
    const c1 = await cust('order_change_request', [tok('tok-A'), 'key-chg-1000004', ip(), o3.code, 'cancel', null], 'bytea,text,text,text,text,text')
    const acc = await staff('admin_change_resolve', [o3.code, c1.changeRequest.ref, 'accept_cancel', 'Theo yêu cầu', null, w, ST], 'text,text,text,text,jsonb,integer,text'); expect(acc.ok).toBe(true); expect(acc.order.status).toBe('cancelled')
    expect(await cust('order_change_request', [tok('tok-A'), 'key-chg-1000005', ip(), o3.code, 'change', 'x'], 'bytea,text,text,text,text,text')).toEqual({ ok: false, code: 'STATE_NOT_ALLOWED' })    // nothing to change on a cancelled order
    const o4 = await newOrder('tok-A'); let x = (await adminOrder(o4.code)).version
    x = (await staff('admin_order_record_payment', [o4.code, 'cod', 1972800, 'EVID-1', x, ST])).version
    const c2 = await cust('order_change_request', [tok('tok-A'), 'key-chg-1000006', ip(), o4.code, 'cancel', null], 'bytea,text,text,text,text,text')
    expect(await staff('admin_change_resolve', [o4.code, c2.changeRequest.ref, 'accept_cancel', null, null, x, ST], 'text,text,text,text,jsonb,integer,text')).toEqual({ ok: false, code: 'STATE_NOT_ALLOWED' })   // paid: placeholder policy denies, no refund
    expect((await adminOrder(o4.code)).status).not.toBe('cancelled')
    expect((await staff('admin_event_append', ['order', o4.code, 'negotiation_note', 'Đã liên hệ khách', x, ST], 'text,text,text,text,integer,text')).ok).toBe(true)
  })

  it('staff list/detail: queues are filterable, contact values are staff-visible only, unknown codes are NOT_FOUND_ADMIN', async () => {
    const l = await staff('admin_order_list', [null, 100, 0], 'text,integer,integer'); expect(l.ok).toBe(true); expect(l.total).toBeGreaterThan(5)
    expect(l.items[0]).toMatchObject({ code: expect.stringMatching(/^DH-/), customerPhone: expect.stringMatching(/^09/), fees: expect.any(String), payment: expect.any(String) })
    expect((await staff('admin_order_list', ['cancelled', 25, 0], 'text,integer,integer')).items.every((i) => i.status === 'cancelled')).toBe(true)
    expect(await staff('admin_order_get', ['DH-0000000000'])).toEqual({ ok: false, code: 'NOT_FOUND_ADMIN' })
    expect(await staff('admin_order_confirm_fees', ['DH-0000000000', 1, 0, ST])).toEqual({ ok: false, code: 'NOT_FOUND_ADMIN' })
    const note = await staff('admin_order_add_note', [(l.items[0]).code, 'Khách quen', l.items[0].version, ST]); expect(note.ok).toBe(true)
  })

  it('recovery list: ONE row per accessible subject after accept, adjustment, change and consent attempts; quote-origin orders are listed without an attemptId', async () => {
    await boot('tok-D')
    const rfq = await newRfq('tok-D')
    expect((await cust('rfq_adjust', [tok('tok-D'), 'adj-key-00000001', ip(), rfq.code, 'Xin bớt 5%'], 'bytea,text,text,text,text')).ok).toBe(true)
    expect((await issue(rfq.code, await rfqVer(rfq.code))).ok).toBe(true)
    const acc = await accept('tok-D', rfq.code, 1, 'acc-key-00000001'); expect(acc.ok, JSON.stringify(acc)).toBe(true)
    expect((await cust('order_change_request', [tok('tok-D'), 'chg-key-00000001', ip(), acc.order.code, 'cancel', ''], 'bytea,text,text,text,text,text')).ok).toBe(true)
    const items = (await cust('submissions_list', [tok('tok-D')], 'bytea')).items
    expect(items).toHaveLength(2)
    expect(items.filter((i) => i.code === rfq.code && i.kind === 'rfq')).toHaveLength(1); expect(items.find((i) => i.code === rfq.code).attemptId).toMatch(/^att-/)
    const o = items.filter((i) => i.code === acc.order.code); expect(o).toHaveLength(1); expect(o[0]).toMatchObject({ kind: 'order', origin: 'quote', attemptId: null })
    // a retail order keeps its submission attemptId and appears once
    const retail = await newOrder('tok-D'); const again = (await cust('submissions_list', [tok('tok-D')], 'bytea')).items
    expect(again.filter((i) => i.code === retail.code)).toHaveLength(1); expect(again.find((i) => i.code === retail.code).attemptId).toMatch(/^att-/)
    // another principal never sees these rows
    expect((await cust('submissions_list', [tok('tok-B')], 'bytea')).items.some((i) => i.code === rfq.code || i.code === acc.order.code)).toBe(false)
  })

  it('rollback of the two ops steps restores the earlier plans exactly and they can be applied again', async () => {
    await db.query(read(`${C}003-submissions-fix.rollback.sql`))
    await db.query(read(`${C}002-ops-functions.rollback.sql`))
    expect((await db.query(read(`${C}002-ops-functions.pre.sql`))).rows[0].ok).toBe(true)
    expect((await cust('rfq_read', [tok('tok-A'), 'BG-0000000000'], 'bytea,text')).ok).toBe(false)
    await db.query(read(`${C}001-ops-schema.rollback.sql`))
    expect((await db.query(read(`${C}001-ops-schema.pre.sql`))).rows[0].ok).toBe(true)
    expect((await submissionsOk())).toBe(true)
    await db.query(read(`${C}001-ops-schema.sql`)); await db.query(read(`${C}002-ops-functions.sql`)); await db.query(read(`${C}003-submissions-fix.sql`))
    expect((await db.query(read(`${C}001-ops-schema.post.sql`))).rows[0].ok).toBe(true); expect((await db.query(read(`${C}002-ops-functions.post.sql`))).rows[0].ok).toBe(true)
  })
  const submissionsOk = async () => (await cust('submissions_list', [tok('tok-A')], 'bytea')).ok === true
})
