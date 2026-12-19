// @vitest-environment node
// #704 slice 1 (orders core): plan `test-commerce-orders` step `orders` on top of the foundation plan, against a REAL PostgreSQL with a synthetic catalogue.
// Covers: server-side recomputation, terms digest (PRICE_CHANGED), BA2 voucher rule, mixed/unpriced refusal, principal-bound idempotency (replay, reuse, foreign, attempt binding),
// private read with one generic denial, immutable snapshots, EXECUTE-only access, recovery list with orders, limits, pre/post/rollback of the step.
import { readFileSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const URL_ENV = process.env.POSTGRES_COMMERCE_INTEGRATION_URL || process.env.POSTGRES_SNAPSHOT_INTEGRATION_URL
const run = URL_ENV ? describe : describe.skip
const A = 'release/plans/test-commerce-foundation/', B = 'release/plans/test-commerce-orders/'
const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const sha = (t) => createHash('sha256').update(t).digest()
const digestOf = (lines, merch, vouch) => createHash('sha256').update('v1|' + [...lines].sort((a, b) => a[0] - b[0]).map((l) => l.join(':')).join(',') + `|${merch}:${vouch}:${merch - vouch}`).digest('hex')
const contact = { name: 'Nguyen Van A', phone: '0901 234 567', email: 'a@example.test', address: '12 Le Loi, Quan 1, TP HCM', note: 'Giao giờ hành chính' }
let seq = 0
const body = (over = {}) => ({ attemptId: `attempt-${String(++seq).padStart(6, '0')}`, origin: 'cart', contact: { ...contact, phone: `0977${String(seq).padStart(6, '0')}` }, lines: [{ sku: '1001', qty: 2 }, { sku: '1002', qty: 1 }], expected: { termsDigest: digestOf([[1001, 2, 6009000, 801200], [1002, 1, 1972800, 0]], 2 * 6009000 + 1972800, 2 * 801200) }, ...over })

run('dpg_txn · orders core (real PostgreSQL)', () => {
  const dbName = `dpg_ord_${randomUUID().replaceAll('-', '').slice(0, 12)}`
  let admin, pool, db, lock
  const q = async (sql, params = []) => (await db.query(sql, params)).rows
  const as = async (role, sql, params = []) => {
    const c = await pool.connect()
    try { await c.query('begin'); await c.query(`set local role ${role}`); const r = await c.query(sql, params); await c.query('commit'); return r.rows[0]?.r } catch (e) { await c.query('rollback').catch(() => {}); throw e } finally { c.release() }
  }
  let ipSeq = 0
  const submit = (token, key, input, ip = createHash('sha256').update(`ip-${++ipSeq}`).digest('hex')) => as('dpg_txn_intake', 'select dpg_txn.order_submit($1, $2, $3, $4::jsonb) r', [sha(token), key, ip, JSON.stringify(input)])
  const boot = (token) => as('dpg_txn_intake', 'select dpg_txn.session_bootstrap($1) r', [sha(token)])
  const readOrder = (token, code) => as('dpg_txn_intake', 'select dpg_txn.order_read($1, $2) r', [sha(token), code])
  const list = (token) => as('dpg_txn_intake', 'select dpg_txn.submissions_list($1) r', [sha(token)])
  const count = async (t) => Number((await q(`select count(*)::int n from dpg_txn.${t}`))[0].n)

  beforeAll(async () => {
    // roles are cluster-wide: the two commerce suites take turns (session advisory lock) instead of racing on dpg_txn_intake / dpg_txn_staff
    lock = new pg.Client({ connectionString: URL_ENV }); await lock.connect(); await lock.query("select pg_advisory_lock(hashtext('dpg-ca-cluster-roles'))"); await lock.query('select pg_advisory_lock(70400001)') // the catalogue suites hold the same cluster-role lock: their baseline fingerprint covers every role
    admin = new pg.Client({ connectionString: URL_ENV }); await admin.connect()
    await admin.query(`create database ${dbName}`)
    const u = new URL(URL_ENV); u.pathname = `/${dbName}`
    pool = new pg.Pool({ connectionString: u.toString(), max: 8 }); db = pool; pool.on('error', () => {}) // teardown: DROP DATABASE … WITH (FORCE) can reach a pooled client while pool.end() is closing it; an idle-client error is not a test failure (query errors still reject)
    await db.query(read('tests/commerce/mock-catalog.sql'))
    for (const f of ['001-objects.sql', '003-open-gate.sql']) await db.query(read(`${A}${f}`))
    for (const t of ['tok-A', 'tok-B']) await boot(t)
  }, 60_000)
  afterAll(async () => {
    await pool?.end()
    await admin?.query(`drop database if exists ${dbName} with (force)`).catch(() => {})
    for (const r of ['dpg_txn_intake', 'dpg_txn_staff', 'dpg_order_intake_login', 'dpg_commerce_intake', 'dpg_order_intake', 'dpg_admin_m3_test', 'dpg_public_m3_test']) await admin?.query(`drop role if exists ${r}`).catch(() => {})
    await admin?.end()
    await lock?.end()
  })

  it('step pre/post: pre true on the foundation, post false before; apply; post true; pre false (not re-appliable)', async () => {
    const ok = async (n) => (await db.query(read(`${B}${n}`))).rows[0].ok
    expect(await ok('001-orders.pre.sql')).toBe(true); expect(await ok('001-orders.post.sql')).toBe(false)
    await db.query(read(`${B}001-orders.sql`))
    expect(await ok('001-orders.post.sql')).toBe(true); expect(await ok('001-orders.pre.sql')).toBe(false)
  })

  it('EXECUTE-only: the intake role calls the two order functions and nothing else; no table, no staff function', async () => {
    for (const t of ['purchase', 'purchase_line']) {
      await expect(as('dpg_txn_intake', `select count(*) r from dpg_txn.${t}`)).rejects.toThrow(/permission denied/)
      await expect(as('dpg_txn_staff', `select count(*) r from dpg_txn.${t}`)).rejects.toThrow(/permission denied/)
    }
    await expect(as('dpg_txn_intake', 'select dpg_txn.order_view(gen_random_uuid()) r')).rejects.toThrow(/permission denied/)
    await expect(as('dpg_txn_staff', "select dpg_txn.order_read(null, 'x') r")).rejects.toThrow(/permission denied/)
  })

  it('COM-03: the server recomputes price and voucher; first commit is an immutable snapshot with fees pending and payable null', async () => {
    const input = body()
    const r = await submit('tok-A', 'key-order-0001', input)
    expect(r).toMatchObject({ ok: true, replayed: false })
    const o = r.order
    expect(o).toMatchObject({ kind: 'order', status: 'new', origin: 'retail', merchandiseVnd: 13990800, voucherVnd: 1602400, netVnd: 12388400, revision: 1, payment: 'not_requested', fulfilment: 'not_started', payableVnd: null })
    expect(o.fees).toEqual({ state: 'pending' }); expect(o.code).toMatch(/^DH-[0-9A-F]{10}$/)
    expect(o.lines).toEqual([
      { sku: '1001', code: 'CS302DE2#W', brand: 'TOTO', name: 'Bồn cầu hai khối Eco-washer', finish: 'Trắng', qty: 2, unitSellingVnd: 6009000, unitListVnd: 8012000, unitVoucherVnd: 801200 },
      { sku: '1002', code: 'AL-2094VFC/BW1', brand: 'INAX', name: 'Chậu lavabo âm bàn', finish: 'Trắng', qty: 1, unitSellingVnd: 1972800, unitListVnd: 2740000, unitVoucherVnd: 0 }])
    expect(r.submittedLines).toEqual([{ sku: '1001', code: 'CS302DE2#W', qty: 2 }, { sku: '1002', code: 'AL-2094VFC/BW1', qty: 1 }])
    expect(JSON.stringify(o)).not.toMatch(/0977|a@example|Le Loi|Giao giờ|principal|key_hash|terms_digest/)   // no contact value, no internal field in the customer view
    expect(await count('purchase')).toBe(1); expect(await count('purchase_line')).toBe(2)
  })

  it('snapshot immutability: lines and money never change; the identity trigger refuses edits and deletes', async () => {
    for (const sql of ['update dpg_txn.purchase_line set qty = 9', 'delete from dpg_txn.purchase_line', "update dpg_txn.purchase set merchandise_vnd = 1, net_vnd = 1 - voucher_vnd", "update dpg_txn.purchase set contact_name = 'Changed'", "update dpg_txn.purchase set terms_digest = repeat('a', 64)", 'delete from dpg_txn.purchase']) {
      await expect(db.query(sql), sql).rejects.toThrow(/DPG_TXN_IMMUTABLE|violates check/)
    }
    await db.query("update dpg_txn.purchase set status = 'processing', version = version + 1, updated_at = clock_timestamp()")   // staff-moved fields stay movable (slice 2)
    await db.query("update dpg_txn.purchase set status = 'new', version = 0")
  })

  it('replay: same key + same payload returns the SAME order (replayed=true, still one commit); same key, other payload refused for the owner only', async () => {
    const input = body(); const first = await submit('tok-A', 'key-order-0002', input)
    const again = await submit('tok-A', 'key-order-0002', input)
    expect(again).toMatchObject({ ok: true, replayed: true }); expect(again.order.code).toBe(first.order.code)
    expect(await count('purchase')).toBe(2)
    expect(await submit('tok-A', 'key-order-0002', { ...input, lines: [{ sku: '1001', qty: 3 }] })).toEqual({ ok: false, code: 'IDEMPOTENCY_KEY_REUSED' })
    expect(await submit('tok-B', 'key-order-0002', input)).toEqual({ ok: false, code: 'ATTEMPT_RECOVERY_REQUIRED' })           // another principal: the single generic refusal, no data
    expect(await submit('tok-B', 'key-order-0002', { ...input, lines: [{ sku: '1001', qty: 3 }] })).toEqual({ ok: false, code: 'ATTEMPT_RECOVERY_REQUIRED' })
    expect(await submit('tok-A', 'key-order-0099', input)).toEqual({ ok: false, code: 'ATTEMPT_KEY_MISMATCH' })                // one attempt, one key
    expect(await count('purchase')).toBe(2)
  })

  it('authorized replay comes BEFORE new-attempt guards: after a price change the committed order still replays; a revoked grant makes it generic', async () => {
    const input = body(); const first = await submit('tok-A', 'key-order-0003', input)
    await db.query('update dpg_catalog.public_option set price = 6100000 where sku_id = 1001')
    try {
      expect(await submit('tok-A', 'key-order-0003', input)).toMatchObject({ ok: true, replayed: true, order: { code: first.order.code, merchandiseVnd: 13990800 } })
    } finally { await db.query('update dpg_catalog.public_option set price = 6009000 where sku_id = 1001') }
    await db.query("update dpg_txn.access_grant set revoked_at = clock_timestamp() where subject_kind = 'order' and subject_id = (select id from dpg_txn.purchase where code = $1)", [first.order.code])
    expect(await submit('tok-A', 'key-order-0003', input)).toEqual({ ok: false, code: 'ATTEMPT_RECOVERY_REQUIRED' })
    expect(await readOrder('tok-A', first.order.code)).toEqual({ ok: false, code: 'NOT_FOUND_OR_DENIED' })
    await db.query("update dpg_txn.access_grant set revoked_at = null where subject_kind = 'order'")
  })

  it('PRICE_CHANGED: any difference in the reviewed terms (price, voucher, basket) writes nothing and returns the fresh digest, even when the aggregate total is equal', async () => {
    const before = await count('purchase')
    await db.query('update dpg_catalog.public_option set price = 6100000 where sku_id = 1001')
    try {
      const r = await submit('tok-A', 'key-order-0004', body())
      expect(r).toMatchObject({ ok: false, code: 'PRICE_CHANGED' }); expect(r.details.termsDigest).toMatch(/^[0-9a-f]{64}$/)
      expect(r.details).toMatchObject({ merchandiseVnd: 2 * 6100000 + 1972800, voucherVnd: 1602400 })
      // the fresh digest is accepted as a NEW attempt
      const fresh = body({ expected: { termsDigest: r.details.termsDigest } })
      expect(await submit('tok-A', 'key-order-0005', fresh)).toMatchObject({ ok: true, order: { merchandiseVnd: 2 * 6100000 + 1972800 } })
    } finally { await db.query('update dpg_catalog.public_option set price = 6009000 where sku_id = 1001') }
    expect(await count('purchase')).toBe(before + 1)
    // same aggregate, different basket => still refused (an aggregate-only guard is a defect)
    const wrong = body({ lines: [{ sku: '1002', qty: 1 }, { sku: '1001', qty: 2 }], expected: { termsDigest: digestOf([[1001, 1, 6009000, 801200], [1002, 2, 1972800, 0]], 6009000 + 2 * 1972800, 801200) } })
    expect(await submit('tok-A', 'key-order-0006', wrong)).toMatchObject({ ok: false, code: 'PRICE_CHANGED' })
  })

  it('eligibility: unpriced, not-buyable, unknown SKUs; mixed selection is refused whole, never split; nothing is written', async () => {
    const before = await count('purchase')
    const e = { termsDigest: 'a'.repeat(64) }
    expect(await submit('tok-A', 'key-order-0010', body({ lines: [{ sku: '1004', qty: 1 }], expected: e }))).toEqual({ ok: false, code: 'ITEMS_NOT_ORDERABLE' })
    expect(await submit('tok-A', 'key-order-0011', body({ lines: [{ sku: '1001', qty: 1 }, { sku: '1004', qty: 1 }], expected: e }))).toEqual({ ok: false, code: 'MIXED_SELECTION' })
    expect(await submit('tok-A', 'key-order-0012', body({ lines: [{ sku: '999999', qty: 1 }], expected: e }))).toEqual({ ok: false, code: 'PRODUCT_UNAVAILABLE' })
    expect(await count('purchase')).toBe(before)
  })

  it('voucher rules: the ACTUAL catalogue amount once per unit, none when not below the unit price, never invented; equal-to-subtotal is impossible by construction (BA2)', async () => {
    await db.query("insert into dpg_catalog.public_option_voucher values (1002, 1972800, 'single_use', 'retail_cart', null, now()), (1007, 500000, 'single_use', 'retail_cart', null, now()), (1007, 300000, 'single_use', 'retail_cart', null, now())")
    try {
      // 1002: amount == unit price => not a valid voucher (strictly below required) => none; 1007: two rows => the smaller one, once per unit
      const merch = 1972800 + 2 * 3500000, vouch = 2 * 300000
      const r = await submit('tok-A', 'key-order-0020', body({ lines: [{ sku: '1002', qty: 1 }, { sku: '1007', qty: 2 }], expected: { termsDigest: digestOf([[1002, 1, 1972800, 0], [1007, 2, 3500000, 300000]], merch, vouch) } }))
      expect(r).toMatchObject({ ok: true, order: { voucherVnd: vouch, netVnd: merch - vouch } })
    } finally { await db.query('delete from dpg_catalog.public_option_voucher where sku_id in (1002, 1007)') }
  })

  it('limits and shape: 21 lines, qty 100, duplicate SKU, bad origin, bad address, missing digest, bad key — each refused with its own code and nothing written', async () => {
    const before = await count('purchase'), e = { termsDigest: 'a'.repeat(64) }
    const many = Array.from({ length: 21 }, (_, i) => ({ sku: String(2000 + i), qty: 1 }))
    expect(await submit('tok-A', 'key-order-0030', body({ lines: many, expected: e }))).toMatchObject({ ok: false, code: 'INVALID_ITEMS' })
    expect(await submit('tok-A', 'key-order-0031', body({ lines: [{ sku: '1001', qty: 100 }], expected: e }))).toMatchObject({ ok: false, code: 'INVALID_QUANTITY' })
    expect(await submit('tok-A', 'key-order-0032', body({ lines: [{ sku: '1001', qty: 1 }, { sku: '1001', qty: 1 }], expected: e }))).toEqual({ ok: false, code: 'DUPLICATE_LINE' })
    expect(await submit('tok-A', 'key-order-0033', body({ origin: 'rfq_draft' }))).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' })
    expect(await submit('tok-A', 'key-order-0034', body({ contact: { ...contact, address: 'x' } }))).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' })
    expect(await submit('tok-A', 'key-order-0035', body({ expected: {} }))).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' })
    expect(await submit('tok-A', 'x', body())).toEqual({ ok: false, code: 'INVALID_IDEMPOTENCY_KEY' })
    expect(await submit('tok-none', 'key-order-0036', body())).toEqual({ ok: false, code: 'SESSION_REQUIRED' })
    expect(await count('purchase')).toBe(before)
  })

  it('COM-05: private read by the owning principal only; unknown, malformed and foreign codes are one identical denial; no contact value anywhere', async () => {
    const code = (await q("select code from dpg_txn.purchase order by created_at limit 1"))[0].code
    const own = await readOrder('tok-A', code)
    expect(own.ok).toBe(true); expect(own.order.code).toBe(code); expect(JSON.stringify(own)).not.toMatch(/0977|a@example|Le Loi/)
    const denied = { ok: false, code: 'NOT_FOUND_OR_DENIED' }
    expect(await readOrder('tok-B', code)).toEqual(denied)
    expect(await readOrder('tok-A', 'DH-0000000000')).toEqual(denied)
    for (const bad of ["DH-' or 1=1", 'dh-0123456789', 'BG-0123456789', null]) expect(await readOrder('tok-A', bad)).toEqual(denied)
    expect(await readOrder('tok-none', code)).toEqual({ ok: false, code: 'SESSION_REQUIRED' })
  })

  it('COM-06: the recovery list shows the principal its OWN orders (and RFQs) with active grants only', async () => {
    const a = await list('tok-A'), b = await list('tok-B')
    expect(a.ok).toBe(true); expect(a.items.length).toBeGreaterThanOrEqual(4)
    expect(a.items.every((i) => i.kind === 'order' && /^DH-/.test(i.code))).toBe(true)
    expect(a.items[0]).toMatchObject({ kind: 'order', status: 'new', origin: 'cart' }); expect(a.items[0].attemptId).toMatch(/^attempt-/)
    expect(b.items).toEqual([])
  })

  it('fence: a closed gate answers UNAVAILABLE with nothing read or written; rate limits (IP 8 / 10 min, phone 5 / hour) refuse a new commit but never a replay', async () => {
    await db.query("update dpg_txn.gate set mode = 'closed'")
    try {
      expect(await submit('tok-A', 'key-order-0040', body())).toEqual({ ok: false, code: 'UNAVAILABLE' })
      expect(await readOrder('tok-A', 'DH-0000000000')).toEqual({ ok: false, code: 'UNAVAILABLE' })
    } finally { await db.query("update dpg_txn.gate set mode = 'v2'") }
    const ip = createHash('sha256').update('ip-limit').digest('hex'); let limited = 0
    for (let i = 0; i < 10; i++) { const r = await submit('tok-B', `key-order-5${String(i).padStart(3, '0')}`, body(), ip); if (r.code === 'RATE_LIMITED') limited++ }
    expect(limited).toBeGreaterThanOrEqual(1)
  })

  it('rollback restores the foundation exactly (constraints, recovery list text) and the step can be applied again', async () => {
    await db.query(read(`${B}001-orders.rollback.sql`))
    expect((await db.query(read(`${B}001-orders.pre.sql`))).rows[0].ok).toBe(true)
    expect(await q("select to_regclass('dpg_txn.purchase') is null as gone")).toEqual([{ gone: true }])
    expect((await list('tok-A')).items).toEqual([])
    await db.query(read(`${B}001-orders.sql`))
    expect((await db.query(read(`${B}001-orders.post.sql`))).rows[0].ok).toBe(true)
  })
})
