// @vitest-environment node
// #703 Commerce Foundation: the TEST plan `test-commerce-foundation` executed against a REAL PostgreSQL (CI service or local), with a synthetic stand-in for the
// Catalogue projection. Covers the invariants this task owns: fence, principal-bound idempotency, authorization before replay, one attempt/one key, immutable snapshots,
// no price/voucher/total in an RFQ, private reads by active grant only, staff inbox slice, EXECUTE-only access. Skipped when no database URL is provided.
import { readFileSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const URL_ENV = process.env.POSTGRES_COMMERCE_INTEGRATION_URL || process.env.POSTGRES_SNAPSHOT_INTEGRATION_URL
const run = URL_ENV ? describe : describe.skip
const PLAN = 'release/plans/test-commerce-foundation/'
const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const sha = (text) => createHash('sha256').update(text).digest()
const hex = (text) => createHash('sha256').update(text).digest('hex')
const contact = { name: 'Nguyen Van A', phone: '0901 234 567', email: 'a@example.test', note: 'Cần tư vấn' }
const lines = (...l) => l
let nextAttempt = 0
const input = (over = {}) => ({ attemptId: `attempt-${String(++nextAttempt).padStart(6, '0')}`, contact: { ...contact, phone: `0988${String(nextAttempt).padStart(6, '0')}` }, lines: [{ sku: '1004', qty: 2, desired: 1500000 }, { sku: '1001', qty: 1 }], ...over })

run('dpg_txn · commerce foundation (real PostgreSQL)', () => {
  const dbName = `dpg_txn_${randomUUID().replaceAll('-', '').slice(0, 12)}`
  let admin, pool, db, lock
  const q = async (sql, params = []) => (await db.query(sql, params)).rows
  /** Runs one function call as a limited role in its own transaction, exactly like the Worker's SET LOCAL ROLE. */
  const as = async (role, sql, params = []) => {
    const c = await pool.connect()
    try {
      await c.query('begin'); await c.query(`set local role ${role}`)
      const r = await c.query(sql, params); await c.query('commit'); return r.rows[0]?.r
    } catch (e) { await c.query('rollback').catch(() => {}); throw e } finally { c.release() }
  }
  let ipSeq = 0
  const submit = (token, key, body, ip = hex(`ip-auto-${++ipSeq}`)) => as('dpg_txn_intake', 'select dpg_txn.rfq_submit($1, $2, $3, $4::jsonb) r', [sha(token), key, ip, JSON.stringify(body)])
  const boot = (token) => as('dpg_txn_intake', 'select dpg_txn.session_bootstrap($1) r', [sha(token)])
  const submissions = (token) => as('dpg_txn_intake', 'select dpg_txn.submissions_list($1) r', [sha(token)])
  const rfqRead = (token, code) => as('dpg_txn_intake', 'select dpg_txn.rfq_read($1, $2) r', [sha(token), code])
  const count = async (table) => Number((await q(`select count(*)::int n from dpg_txn.${table}`))[0].n)

  beforeAll(async () => {
    // roles are cluster-wide: the two commerce suites take turns (session advisory lock) instead of racing on dpg_txn_intake / dpg_txn_staff
    lock = new pg.Client({ connectionString: URL_ENV }); await lock.connect(); await lock.query("select pg_advisory_lock(hashtext('dpg-ca-cluster-roles'))"); await lock.query('select pg_advisory_lock(70400001)') // the catalogue suites hold the same cluster-role lock: their baseline fingerprint covers every role
    admin = new pg.Client({ connectionString: URL_ENV }); await admin.connect()
    await admin.query(`create database ${dbName}`)
    const u = new URL(URL_ENV); u.pathname = `/${dbName}`
    pool = new pg.Pool({ connectionString: u.toString(), max: 12 }); pool.on('error', () => {}) // teardown: DROP DATABASE … WITH (FORCE) can reach a pooled client while pool.end() is closing it; an idle-client error is not a test failure (query errors still reject)
    db = pool
    await db.query(read('tests/commerce/mock-catalog.sql'))
    expect((await db.query(read(`${PLAN}001-objects.pre.sql`))).rows[0].ok).toBe(true)
  }, 60_000)
  afterAll(async () => {
    await pool?.end()
    await admin?.query(`drop database if exists ${dbName} with (force)`).catch(() => {})
    await admin?.query('drop role if exists dpg_txn_intake').catch(() => {})
    await admin?.query('drop role if exists dpg_txn_staff').catch(() => {})
    await admin?.query('drop role if exists dpg_admin_api_test').catch(() => {})
    for (const r of ['dpg_order_intake_login', 'dpg_commerce_intake', 'dpg_order_intake', 'dpg_creator_x', 'dpg_admin_m3_test', 'dpg_public_m3_test']) await admin?.query(`drop role if exists ${r}`).catch(() => {})
    await admin?.end()
    await lock?.end()
  })

  it('applies the reviewed objects step and passes its own postcheck (closed gate, no table grant, EXECUTE-only)', async () => {
    // a whole-plan check also runs the postcheck of a step that is not applied yet: on a database WITHOUT the schema it must answer false, never raise
    expect((await db.query(read(`${PLAN}001-objects.post.sql`))).rows[0].ok).toBe(false)
    await db.query(read(`${PLAN}001-objects.sql`))
    const post = await db.query(read(`${PLAN}001-objects.post.sql`))
    expect(post.rows[0].ok).toBe(true)
    expect((await db.query(read(`${PLAN}001-objects.pre.sql`))).rows[0].ok).toBe(false) // not re-appliable
  })

  it('plan step intake-login: the existing TEST login moves from its two legacy SET-only memberships to exactly SET-only dpg_txn_intake, with no other reach', async () => {
    const ok = async (name) => (await db.query(read(`${PLAN}${name}`))).rows[0].ok
    const memberships = async () => (await q(`select r.rolname role, m.set_option "set", m.inherit_option inh, m.admin_option adm from pg_auth_members m join pg_roles r on r.oid = m.roleid where m.member = 'dpg_order_intake_login'::regrole order by 1`))
    expect(await memberships()).toEqual([{ role: 'dpg_commerce_intake', set: true, inh: false, adm: false }, { role: 'dpg_order_intake', set: true, inh: false, adm: false }])
    // Supabase grants the creating admin role membership (with ADMIN) of every role it creates; that must not matter for the login's own reach
    await db.query('create role dpg_creator_x nologin'); await db.query('grant dpg_order_intake_login to dpg_creator_x with admin true')
    expect(await ok('002-intake-login.pre.sql')).toBe(true)
    expect(await ok('002-intake-login.post.sql')).toBe(false)           // legacy privileges still held: the step has not happened
    await db.query(read(`${PLAN}002-intake-login.sql`))
    expect(await memberships()).toEqual([{ role: 'dpg_txn_intake', set: true, inh: false, adm: false }])
    expect(await ok('002-intake-login.post.sql')).toBe(true)
    expect(await ok('002-intake-login.pre.sql')).toBe(false)             // not re-appliable
    // the login reaches nothing by itself: no dpg_txn function, table or schema usage; only SET ROLE dpg_txn_intake
    await expect(as('dpg_order_intake_login', 'select dpg_txn.session_bootstrap(null) r')).rejects.toThrow(/permission denied/)
    // rollback restores the exact earlier state; re-apply for the rest of the chain
    await db.query(read(`${PLAN}002-intake-login.rollback.sql`))
    expect(await memberships()).toEqual([{ role: 'dpg_commerce_intake', set: true, inh: false, adm: false }, { role: 'dpg_order_intake', set: true, inh: false, adm: false }])
    expect(await ok('002-intake-login.pre.sql')).toBe(true)
    await db.query(read(`${PLAN}002-intake-login.sql`))
    expect(await ok('002-intake-login.post.sql')).toBe(true)
  })

  it('plan step rfq-submit-probe: forward-fix of rfq_submit (catalogue probe by id array) keeps signature, owner, privileges and result; rollback restores the exact previous text', async () => {
    const ok = async (name) => (await db.query(read(`${PLAN}${name}`))).rows[0].ok
    const grants = async () => (await q(`select proowner::regrole::text o, prosecdef, proconfig, proacl::text acl from pg_proc where oid = 'dpg_txn.rfq_submit(bytea,text,text,jsonb)'::regprocedure`))[0]
    const before = await grants(), srcBefore = (await q(`select prosrc from pg_proc where oid = 'dpg_txn.rfq_submit(bytea,text,text,jsonb)'::regprocedure`))[0].prosrc
    expect(await ok('005-rfq-submit-probe.pre.sql')).toBe(true)
    expect(await ok('005-rfq-submit-probe.post.sql')).toBe(false)
    await db.query(read(`${PLAN}005-rfq-submit-probe.sql`))
    expect(await grants()).toEqual(before)                       // owner, security definer, search_path and EXECUTE grants unchanged by create or replace
    expect(await ok('005-rfq-submit-probe.post.sql')).toBe(true)
    expect(await ok('005-rfq-submit-probe.pre.sql')).toBe(false)  // not re-appliable
    await db.query(read(`${PLAN}005-rfq-submit-probe.rollback.sql`))
    expect((await q(`select prosrc from pg_proc where oid = 'dpg_txn.rfq_submit(bytea,text,text,jsonb)'::regprocedure`))[0].prosrc).toBe(srcBefore)   // byte-identical previous text
    expect(await grants()).toEqual(before)
    expect(await ok('005-rfq-submit-probe.post.sql')).toBe(false)
    await db.query(read(`${PLAN}005-rfq-submit-probe.sql`))      // leave applied for the whole suite below
    expect(await ok('005-rfq-submit-probe.post.sql')).toBe(true)
  })

  it('FENCE: while the gate is closed every customer function answers UNAVAILABLE and reads/writes nothing', async () => {
    expect(await boot('tok-closed')).toEqual({ ok: false, code: 'UNAVAILABLE' })
    expect(await submit('tok-closed', 'key-closed-001', input())).toEqual({ ok: false, code: 'UNAVAILABLE' })
    expect(await submissions('tok-closed')).toEqual({ ok: false, code: 'UNAVAILABLE' })
    expect(await rfqRead('tok-closed', 'BG-0000000000')).toEqual({ ok: false, code: 'UNAVAILABLE' })
    expect(await count('principal')).toBe(0); expect(await count('rfq')).toBe(0)
  })

  it('opens the gate through the reviewed step', async () => {
    await db.query(read(`${PLAN}003-open-gate.sql`))
    expect((await db.query(read(`${PLAN}003-open-gate.post.sql`))).rows[0].ok).toBe(true)
  })

  it('EXECUTE-only: the intake and staff roles cannot touch a table, a foreign function or another schema', async () => {
    for (const role of ['dpg_txn_intake', 'dpg_txn_staff']) {
      for (const table of ['principal', 'rfq', 'rfq_line', 'access_grant', 'attempt', 'event', 'rate_bucket', 'gate']) {
        await expect(as(role, `select count(*) r from dpg_txn.${table}`)).rejects.toThrow(/permission denied/)
        await expect(as(role, `insert into dpg_txn.${table} default values`)).rejects.toThrow(/permission denied/)
      }
      await expect(as(role, 'select count(*) r from dpg_catalog.public_option')).rejects.toThrow(/permission denied/)
    }
    await expect(as('dpg_txn_intake', "select dpg_txn.admin_rfq_list(null, 5, 0) r")).rejects.toThrow(/permission denied/)
    await expect(as('dpg_txn_staff', "select dpg_txn.rfq_submit(null, 'k', 'x', '{}'::jsonb) r")).rejects.toThrow(/permission denied/)
    await expect(as('dpg_txn_intake', "select dpg_txn.parse_lines('[]'::jsonb) r")).rejects.toThrow(/permission denied/)
  })

  it('COM-02: the principal is the hash of a server-issued token; an unknown or malformed token never becomes a principal', async () => {
    expect(await boot('tok-A')).toEqual({ ok: true, session: 'established' })
    expect(await boot('tok-A')).toEqual({ ok: true, session: 'existing' })
    expect(await as('dpg_txn_intake', 'select dpg_txn.session_bootstrap($1) r', [Buffer.from('short')])).toEqual({ ok: false, code: 'SESSION_REQUIRED' })
    const before = await count('rfq')
    expect(await submit('tok-never-bootstrapped', 'key-nosess-001', input())).toEqual({ ok: false, code: 'SESSION_REQUIRED' })
    expect(await count('rfq')).toBe(before)
    expect(await count('principal')).toBe(1)
  })

  let first
  it('COM-04: commits an RFQ with exact SKUs and quantities — an unpriced SKU is requestable, no price/voucher/total/contact is stored or returned', async () => {
    const body = input({ contact })
    first = await submit('tok-A', 'key-first-0001', body)
    expect(first.ok).toBe(true); expect(first.replayed).toBe(false)
    expect(first.rfq.code).toMatch(/^BG-[0-9A-F]{10}$/); expect(first.rfq.status).toBe('new')
    expect(first.rfq.lines).toEqual([
      { sku: '1004', code: 'NOPRICE-1', brand: 'INAX', name: 'Sản phẩm chưa có giá bán', qty: 2, desiredUnitVnd: 1500000 },
      { sku: '1001', code: 'CS302DE2#W', brand: 'TOTO', name: 'Bồn cầu hai khối Eco-washer', finish: 'Trắng', qty: 1 },
    ])
    expect(first.submittedLines).toEqual([{ sku: '1004', code: 'NOPRICE-1', qty: 2 }, { sku: '1001', code: 'CS302DE2#W', qty: 1 }])
    const text = JSON.stringify(first)
    for (const forbidden of ['0901', 'example.test', 'Cần tư vấn', 'price', 'voucher', 'total', 'subtotal', 'internal']) expect(text).not.toContain(forbidden)
    expect((await q('select count(*)::int n from dpg_txn.rfq_line')) [0].n).toBe(2)
    expect((await q("select column_name from information_schema.columns where table_schema = 'dpg_txn' and table_name = 'rfq_line' and column_name ~ '(price|voucher|total|amount)'")).map((r) => r.column_name)).toEqual([]) // the only price-like value is the non-binding desired_unit_vnd
    const stored = (await q('select contact_phone from dpg_txn.rfq'))[0].contact_phone
    expect(stored).toBe('0901234567')
  })

  it('replay: the SAME key, principal and payload (lines in any order) returns the same RFQ, never a second one', async () => {
    const before = await count('rfq')
    const again = await submit('tok-A', 'key-first-0001', { attemptId: input().attemptId && (await q('select attempt_id from dpg_txn.attempt'))[0].attempt_id, contact, lines: [{ sku: '1001', qty: 1 }, { sku: '1004', qty: 2, desired: 1500000 }] })
    expect(again.ok).toBe(true); expect(again.replayed).toBe(true)
    expect(again.rfq.code).toBe(first.rfq.code); expect(again.submittedLines).toEqual(first.submittedLines)
    expect(await count('rfq')).toBe(before)
  })

  it('same principal + same key + different payload → IDEMPOTENCY_KEY_REUSED (owner only), nothing written', async () => {
    const attempt = (await q('select attempt_id from dpg_txn.attempt'))[0].attempt_id
    const before = await count('rfq')
    expect(await submit('tok-A', 'key-first-0001', { attemptId: attempt, contact, lines: [{ sku: '1001', qty: 3 }] })).toEqual({ ok: false, code: 'IDEMPOTENCY_KEY_REUSED' })
    expect(await submit('tok-A', 'key-first-0001', { attemptId: attempt, contact: { ...contact, name: 'Someone Else' }, lines: [{ sku: '1004', qty: 2, desired: 1500000 }, { sku: '1001', qty: 1 }] })).toEqual({ ok: false, code: 'IDEMPOTENCY_KEY_REUSED' })
    expect(await count('rfq')).toBe(before)
  })

  it('authorization before replay: another principal using the key (exact or changed payload) gets the single refusal and no data', async () => {
    await boot('tok-B')
    const attempt = (await q('select attempt_id from dpg_txn.attempt'))[0].attempt_id
    const exact = await submit('tok-B', 'key-first-0001', { attemptId: attempt, contact, lines: [{ sku: '1004', qty: 2, desired: 1500000 }, { sku: '1001', qty: 1 }] })
    const changed = await submit('tok-B', 'key-first-0001', input())
    expect(exact).toEqual({ ok: false, code: 'ATTEMPT_RECOVERY_REQUIRED' })
    expect(changed).toEqual(exact)
    expect(JSON.stringify(exact)).not.toContain(first.rfq.code)
  })

  it('one attempt, one key: the same attemptId under ANOTHER key is refused and writes nothing; the original key keeps working', async () => {
    const attempt = (await q('select attempt_id from dpg_txn.attempt'))[0].attempt_id
    const before = await count('rfq')
    expect(await submit('tok-A', 'key-second-001', { attemptId: attempt, contact, lines: [{ sku: '1001', qty: 1 }] })).toEqual({ ok: false, code: 'ATTEMPT_KEY_MISMATCH' })
    expect(await count('rfq')).toBe(before)
    expect((await submit('tok-A', 'key-first-0001', { attemptId: attempt, contact, lines: [{ sku: '1004', qty: 2, desired: 1500000 }, { sku: '1001', qty: 1 }] })).replayed).toBe(true)
  })

  it('a different attemptId is a different intentional attempt: identical contents are NOT deduplicated by cart content', async () => {
    const before = await count('rfq')
    const a = await submit('tok-A', 'key-twin-00001', input({ lines: [{ sku: '1001', qty: 1 }] }))
    const b = await submit('tok-A', 'key-twin-00002', input({ lines: [{ sku: '1001', qty: 1 }] }))
    expect(a.ok && b.ok).toBe(true); expect(a.rfq.code).not.toBe(b.rfq.code)
    expect(await count('rfq')).toBe(before + 2)
  })

  it('guards of a new attempt: unknown SKU, SKU that cannot be quoted, duplicates, quantity, desired price, contact, key and body shape', async () => {
    const before = await count('rfq')
    const check = async (body, code, key = `key-guard-${++nextAttempt}`.padEnd(12, 'x')) => expect(await submit('tok-A', key, body)).toMatchObject({ ok: false, code })
    await check(input({ lines: [{ sku: '9999', qty: 1 }] }), 'PRODUCT_UNAVAILABLE')
    await check(input({ lines: [{ sku: '1001', qty: 1 }, { sku: '9999', qty: 1 }] }), 'PRODUCT_UNAVAILABLE')
    await check(input({ lines: [{ sku: '1006', qty: 1 }] }), 'ITEMS_NOT_RFQ_ELIGIBLE')
    await check(input({ lines: [{ sku: '1005', qty: 1 }] }), 'ITEMS_NOT_RFQ_ELIGIBLE')
    await check(input({ lines: [{ sku: '1001', qty: 1 }, { sku: '1001', qty: 2 }] }), 'DUPLICATE_LINE')
    await check(input({ lines: [] }), 'INVALID_ITEMS')
    await check(input({ lines: 'x' }), 'INVALID_ITEMS')
    await check(input({ lines: [{ sku: '1001', qty: 0 }] }), 'INVALID_QUANTITY')
    await check(input({ lines: [{ sku: '1001', qty: 1.5 }] }), 'INVALID_QUANTITY')
    await check(input({ lines: [{ sku: '1001', qty: '2' }] }), 'INVALID_QUANTITY')
    await check(input({ lines: [{ sku: '1001' }] }), 'INVALID_QUANTITY')
    await check(input({ lines: [{ sku: '1001', qty: 1, desired: 0 }] }), 'VALIDATION_FAILED')
    await check(input({ lines: [{ sku: '1001', qty: 1, desired: -5 }] }), 'VALIDATION_FAILED')
    await check(input({ lines: [{ sku: 1001, qty: 1 }] }), 'VALIDATION_FAILED')
    await check(input({ lines: [{ sku: '10x', qty: 1 }] }), 'VALIDATION_FAILED')
    await check(input({ lines: [7] }), 'VALIDATION_FAILED')
    await check(input({ contact: { ...contact, name: ' ' } }), 'VALIDATION_FAILED')
    await check(input({ contact: { ...contact, phone: '12345' } }), 'VALIDATION_FAILED')
    await check(input({ contact: { ...contact, email: 'not-an-email' } }), 'VALIDATION_FAILED')
    await check(input({ contact: { ...contact, note: 'x'.repeat(1501) } }), 'VALIDATION_FAILED')
    await check(input({ contact: null }), 'VALIDATION_FAILED')
    await check(input({ attemptId: 'short' }), 'VALIDATION_FAILED')
    await check(input({ origin: 'cart' }), 'VALIDATION_FAILED')
    await check(input(), 'INVALID_IDEMPOTENCY_KEY', 'short')
    expect(await as('dpg_txn_intake', 'select dpg_txn.rfq_submit($1, $2, $3, $4::jsonb) r', [sha('tok-A'), 'key-bad-body-1', hex('ip'), '[]'])).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' })
    expect(await count('rfq')).toBe(before)
  })

  it('no invented cap: a large cart and a large quantity are accepted (the contract has no maximum)', async () => {
    const many = Array.from({ length: 7 }, (_, i) => ({ sku: String(1001 + (i % 1)), qty: 1000 + i }))
    expect((await submit('tok-A', 'key-bigqty-001', input({ lines: [many[0]] }))).ok).toBe(true)
    const r = await submit('tok-A', 'key-bigqty-002', input({ lines: [{ sku: '1002', qty: 123456 }, { sku: '1003', qty: 20 }, { sku: '1004', qty: 1 }, { sku: '1007', qty: 5 }] }))
    expect(r.ok).toBe(true); expect(r.rfq.lines.map((l) => l.qty)).toEqual([123456, 20, 1, 5])
  })

  it('replay before new-attempt guards: after the catalogue moved on (no longer RFQ-eligible) an authorized retry still returns the SAME result', async () => {
    const body = input({ lines: [{ sku: '1007', qty: 1 }] })
    const r = await submit('tok-A', 'key-moved-0001', body)
    expect(r.ok).toBe(true)
    await db.query('update dpg_catalog.public_option set can_quote = false, price = 1 where sku_id = 1007')
    const again = await submit('tok-A', 'key-moved-0001', body)
    expect(again).toMatchObject({ ok: true, replayed: true }); expect(again.rfq.code).toBe(r.rfq.code)
    expect(await submit('tok-A', 'key-moved-0002', input({ lines: [{ sku: '1007', qty: 1 }] }))).toMatchObject({ ok: false, code: 'ITEMS_NOT_RFQ_ELIGIBLE' })
    await db.query('update dpg_catalog.public_option set can_quote = true, price = 3500000 where sku_id = 1007')
  })

  it('COM-06: the recovery list is this principal only, newest first, exact immutable lines, no key and no contact', async () => {
    const mine = await submissions('tok-A')
    expect(mine.ok).toBe(true)
    expect(mine.items.length).toBeGreaterThanOrEqual(5)
    const dates = mine.items.map((i) => i.createdAt); expect([...dates].sort().reverse()).toEqual(dates)
    const item = mine.items.find((i) => i.code === first.rfq.code)
    expect(item).toMatchObject({ kind: 'rfq', origin: 'rfq_draft', status: 'new', submittedLines: first.submittedLines })
    expect(item.attemptId).toMatch(/^attempt-/)
    const text = JSON.stringify(mine)
    for (const forbidden of ['key-first', '0901', 'example.test']) expect(text).not.toContain(forbidden)
    expect(await submissions('tok-B')).toEqual({ ok: true, items: [] })
    expect(await submissions('tok-unknown')).toEqual({ ok: false, code: 'SESSION_REQUIRED' })
  })

  it('COM-07: private read needs an active grant; unknown code, other principal and revoked grant are indistinguishable', async () => {
    const mine = await rfqRead('tok-A', first.rfq.code)
    expect(mine).toMatchObject({ ok: true, rfq: { code: first.rfq.code, status: 'new', currentVersion: null } })
    expect(JSON.stringify(mine)).not.toMatch(/0901|example\.test|contact/)
    const denied = [await rfqRead('tok-B', first.rfq.code), await rfqRead('tok-A', 'BG-FFFFFFFFFF'), await rfqRead('tok-A', "BG-' or 1=1 --")]
    for (const d of denied) expect(d).toEqual({ ok: false, code: 'NOT_FOUND_OR_DENIED' })
    expect(await rfqRead('tok-unknown', first.rfq.code)).toEqual({ ok: false, code: 'SESSION_REQUIRED' })
  })

  it('revocation and expiry: replay, the recovery list and the private read all deny — nothing is disclosed for a non-active grant', async () => {
    const body = input({ lines: [{ sku: '1002', qty: 1 }] })
    const r = await submit('tok-A', 'key-revoke-001', body)
    const replay = () => submit('tok-A', 'key-revoke-001', body)
    expect((await replay()).replayed).toBe(true)
    await db.query("update dpg_txn.access_grant set revoked_at = clock_timestamp() where subject_id = (select id from dpg_txn.rfq where code = $1)", [r.rfq.code])
    expect(await replay()).toEqual({ ok: false, code: 'ATTEMPT_RECOVERY_REQUIRED' })
    expect(await rfqRead('tok-A', r.rfq.code)).toEqual({ ok: false, code: 'NOT_FOUND_OR_DENIED' })
    expect(JSON.stringify(await submissions('tok-A'))).not.toContain(r.rfq.code)
    await db.query("update dpg_txn.access_grant set revoked_at = null, expires_at = clock_timestamp() - interval '1 second' where subject_id = (select id from dpg_txn.rfq where code = $1)", [r.rfq.code])
    expect(await replay()).toEqual({ ok: false, code: 'ATTEMPT_RECOVERY_REQUIRED' })
    expect(await rfqRead('tok-A', r.rfq.code)).toEqual({ ok: false, code: 'NOT_FOUND_OR_DENIED' })
  })

  it('concurrency: 8 parallel requests with one key and payload commit exactly ONE RFQ and all return it', async () => {
    const body = input({ lines: [{ sku: '1003', qty: 2 }] })
    const before = await count('rfq')
    const results = await Promise.all(Array.from({ length: 8 }, () => submit('tok-A', 'key-parallel-1', body)))
    expect(results.every((r) => r.ok)).toBe(true)
    expect(new Set(results.map((r) => r.rfq.code)).size).toBe(1)
    expect(results.filter((r) => !r.replayed).length).toBe(1)
    expect(await count('rfq')).toBe(before + 1)
  })

  it('concurrency: the same attemptId under 6 different keys commits one RFQ; the others are ATTEMPT_KEY_MISMATCH and write nothing', async () => {
    const body = input({ lines: [{ sku: '1003', qty: 3 }] })
    const before = await count('rfq')
    const results = await Promise.all(Array.from({ length: 6 }, (_, i) => submit('tok-A', `key-race-attempt-${i}`, body)))
    expect(results.filter((r) => r.ok).length).toBe(1)
    expect(results.filter((r) => !r.ok).every((r) => r.code === 'ATTEMPT_KEY_MISMATCH')).toBe(true)
    expect(await count('rfq')).toBe(before + 1)
  })

  it('concurrency: two principals racing for one key — one wins, the other gets the single refusal', async () => {
    await boot('tok-C')
    const before = await count('rfq')
    const [x, y] = await Promise.all([submit('tok-A', 'key-two-princ-1', input({ lines: [{ sku: '1002', qty: 4 }] })), submit('tok-C', 'key-two-princ-1', input({ lines: [{ sku: '1002', qty: 4 }] }))])
    expect([x.ok, y.ok].sort()).toEqual([false, true])
    expect([x, y].find((r) => !r.ok)).toEqual({ ok: false, code: 'ATTEMPT_RECOVERY_REQUIRED' })
    expect(await count('rfq')).toBe(before + 1)
  })

  it('rate limit (existing 8 per 10 minutes per IP): the refusal writes no RFQ and the counter survives it; replay is never rate limited', async () => {
    await boot('tok-D')
    const ip = hex('ip-flood'); const before = await count('rfq')
    const outcomes = []
    for (let i = 0; i < 10; i++) outcomes.push(await submit('tok-D', `key-flood-${String(i).padStart(4, '0')}`, input({ contact: { ...contact, phone: `09000000${String(i).padStart(2, '0')}` }, lines: [{ sku: '1001', qty: 1 }] }), ip))
    expect(outcomes.filter((o) => o.ok).length).toBe(8)
    expect(outcomes.slice(8)).toEqual([{ ok: false, code: 'RATE_LIMITED', details: { retryAfter: 600 } }, { ok: false, code: 'RATE_LIMITED', details: { retryAfter: 600 } }])
    expect(await count('rfq')).toBe(before + 8)
    expect(Number((await q("select n from dpg_txn.rate_bucket where kind = 'ip' and key_hash = $1", [ip]))[0].n)).toBe(10)
    const attempt = (await q("select attempt_id from dpg_txn.attempt where key_hash = $1", [sha('key-flood-0000')]))[0].attempt_id
    expect((await submit('tok-D', 'key-flood-0000', { attemptId: attempt, contact: { ...contact, phone: '0900000000' }, lines: [{ sku: '1001', qty: 1 }] }, ip)).replayed).toBe(true)
  })

  it('rate limit (existing 5 per hour per phone) is keyed by the hashed phone, not stored in clear', async () => {
    await boot('tok-E')
    const body = (i) => input({ contact: { ...contact, phone: '0933333333' }, lines: [{ sku: '1002', qty: i + 1 }] })
    const outcomes = []
    for (let i = 0; i < 6; i++) outcomes.push(await submit('tok-E', `key-phone-${String(i).padStart(4, '0')}`, body(i), hex(`ip-phone-${i}`)))
    expect(outcomes.filter((o) => o.ok).length).toBe(5)
    expect(outcomes[5]).toEqual({ ok: false, code: 'RATE_LIMITED', details: { retryAfter: 3600 } })
    expect((await q("select key_hash from dpg_txn.rate_bucket where kind = 'phone'")).every((r) => /^[0-9a-f]{64}$/.test(r.key_hash))).toBe(true)
  })

  it('snapshots are immutable: lines, ledger, events and the RFQ identity cannot be changed or deleted', async () => {
    for (const sql of ['update dpg_txn.rfq_line set qty = 99', 'delete from dpg_txn.rfq_line', 'update dpg_txn.attempt set origin = origin', 'delete from dpg_txn.attempt', 'update dpg_txn.event set detail = $$x$$', 'delete from dpg_txn.event',
      "update dpg_txn.rfq set contact_name = 'Changed Name'", "update dpg_txn.rfq set code = 'BG-0000000000'", 'delete from dpg_txn.rfq']) {
      await expect(db.query(sql), sql).rejects.toThrow(/DPG_TXN_IMMUTABLE/)
    }
  })

  describe('ADM-COM-01 slice · staff inbox for the NEW RFQs', () => {
    const staff = (sql, params = []) => as('dpg_txn_staff', sql, params)
    it('plan step admin-inbox: the Admin API role gets exactly the four staff functions (pre/post/rollback pass), nothing else', async () => {
      await db.query('create role dpg_admin_api_test nologin')
      expect((await db.query(read(`${PLAN}004-admin-inbox.pre.sql`))).rows[0].ok).toBe(true)
      expect((await db.query(read(`${PLAN}004-admin-inbox.post.sql`))).rows[0].ok).toBe(false)
      await db.query(read(`${PLAN}004-admin-inbox.sql`))
      expect((await db.query(read(`${PLAN}004-admin-inbox.post.sql`))).rows[0].ok).toBe(true)
      expect((await db.query(read(`${PLAN}004-admin-inbox.pre.sql`))).rows[0].ok).toBe(false)   // not re-appliable
      const api = (sql, params = []) => as('dpg_admin_api_test', sql, params)
      expect((await api('select dpg_txn.admin_rfq_list(null, 5, 0) r')).ok).toBe(true)
      expect((await api('select dpg_txn.admin_rfq_get($1) r', [first.rfq.code])).rfq.code).toBe(first.rfq.code)
      for (const sql of ['select count(*) r from dpg_txn.rfq', 'select dpg_txn.rfq_submit(null, \'k\', \'x\', \'{}\'::jsonb) r', 'select dpg_txn.session_bootstrap(null) r', 'select dpg_txn.rfq_read(null, \'x\') r', 'select count(*) r from dpg_catalog.public_option'])
        await expect(api(sql), sql).rejects.toThrow(/permission denied/)
      await db.query(read(`${PLAN}004-admin-inbox.rollback.sql`))
      await expect(api('select dpg_txn.admin_rfq_list(null, 5, 0) r')).rejects.toThrow(/permission denied/)
      expect((await db.query(read(`${PLAN}004-admin-inbox.pre.sql`))).rows[0].ok).toBe(true)  // clean again
      await db.query(read(`${PLAN}004-admin-inbox.sql`))   // leave applied: the chain-wide postcheck test below runs with every step in place
    })
    it('lists and reads with contact values (staff-visible only) and filters by status', async () => {
      const list = await staff('select dpg_txn.admin_rfq_list(null, 5, 0) r')
      expect(list.ok).toBe(true); expect(list.items.length).toBe(5); expect(list.total).toBeGreaterThan(5)
      expect(list.items[0]).toMatchObject({ status: 'new', version: 0 }); expect(list.items[0].customerPhone).toMatch(/^09/)
      expect((await staff("select dpg_txn.admin_rfq_list('done', 25, 0) r")).total).toBe(0)
      expect((await staff('select dpg_txn.admin_rfq_list(null, 1000, -5) r')).items.length).toBeLessThanOrEqual(100)
      const got = await staff('select dpg_txn.admin_rfq_get($1) r', [first.rfq.code])
      expect(got.rfq.contact).toEqual({ name: 'Nguyen Van A', phone: '0901234567', email: 'a@example.test', note: 'Cần tư vấn' })
      expect(got.rfq.lines.length).toBe(2)
      expect(await staff("select dpg_txn.admin_rfq_get('BG-FFFFFFFFFF') r")).toEqual({ ok: false, code: 'NOT_FOUND_ADMIN' })
      expect(JSON.stringify(got)).not.toMatch(/key_hash|attempt|principal|safe_response/)
    })
    it('status moves new → processing → done with optimistic concurrency; invalid moves and stale versions are refused; history is visible to the customer', async () => {
      const code = first.rfq.code
      expect(await staff("select dpg_txn.admin_rfq_set_status($1, 'done', 0, 'staff-1') r", [code])).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' })
      expect(await staff("select dpg_txn.admin_rfq_set_status($1, 'processing', 5, 'staff-1') r", [code])).toEqual({ ok: false, code: 'VERSION_CONFLICT' })
      expect(await staff("select dpg_txn.admin_rfq_set_status($1, 'processing', 0, 'staff-1') r", [code])).toEqual({ ok: true, status: 'processing', version: 1 })
      expect(await staff("select dpg_txn.admin_rfq_set_status($1, 'processing', 1, 'staff-1') r", [code])).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' })
      expect(await staff("select dpg_txn.admin_rfq_set_status($1, 'done', 1, 'staff-1') r", [code])).toEqual({ ok: true, status: 'done', version: 2 })
      expect(await staff("select dpg_txn.admin_rfq_set_status($1, 'cancelled', 2, 'staff-1') r", [code])).toMatchObject({ ok: false })
      const view = await rfqRead('tok-A', code)
      expect(view.rfq.status).toBe('done'); expect(view.rfq.history.map((h) => h.kind)).toEqual(['submitted', 'status_changed', 'status_changed'])
    })
    it('an internal note is staff-only: it never reaches the customer view or the recovery list', async () => {
      const code = first.rfq.code
      expect(await staff("select dpg_txn.admin_rfq_add_note($1, '   ', 2, 'staff-1') r", [code])).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' })
      expect(await staff("select dpg_txn.admin_rfq_add_note($1, 'Khách quen, ưu tiên gọi lại', 2, 'staff-1') r", [code])).toEqual({ ok: true, version: 3 })
      expect(await staff("select dpg_txn.admin_rfq_add_note($1, 'x', 2, 'staff-1') r", [code])).toEqual({ ok: false, code: 'VERSION_CONFLICT' })
      const admin = await staff('select dpg_txn.admin_rfq_get($1) r', [code])
      expect(admin.rfq.history.at(-1)).toMatchObject({ kind: 'internal_note', customerVisible: false, detail: 'Khách quen, ưu tiên gọi lại' })
      expect(JSON.stringify(await rfqRead('tok-A', code))).not.toContain('Khách quen')
      expect(JSON.stringify(await submissions('tok-A'))).not.toContain('Khách quen')
    })
  })
  it('chain-wide: every step postcheck still holds with ALL steps applied (a release-check must never report drift on its own plan)', async () => {
    for (const f of ['001-objects.post.sql', '002-intake-login.post.sql', '003-open-gate.post.sql', '004-admin-inbox.post.sql', '005-rfq-submit-probe.post.sql']) expect((await db.query(read(`${PLAN}${f}`))).rows[0].ok, f).toBe(true)
  })
})
