// @vitest-environment node
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import pg from 'pg'
import { describe, expect, it } from 'vitest'
import { loadPlan } from '../release/plan.mjs'
import { executeStep, checkPlan } from '../release/plan-sql.mjs'

const url = process.env.POSTGRES_RELEASE02_INTEGRATION_URL
const run = url ? describe : describe.skip
const loaded = loadPlan(process.cwd(), 'prod-commerce')
const sourceSha = 'a'.repeat(40)

it('requires fresh exact-head Commerce recovery evidence despite the D09 development waiver', async () => {
  const args = {
    root: process.cwd(), environment: 'production', planId: loaded.plan.id, stepId: 'activate',
    expectedDigest: loaded.digest, sourceSha, mode: 'apply',
    databaseUrl: 'postgresql://postgres@db.bonxyxluzlxfkdetryoo.supabase.co:5432/postgres',
    now: new Date('2026-12-10T10:00:00Z'),
    connect: async () => { throw new Error('FIXTURE_CONNECTION_BOUNDARY') },
  }
  const backup = {
    path: '.github/workflows/m4-production-backup.yml', head_branch: 'main', conclusion: 'success', created_at: '2026-12-10T09:25:00Z', updated_at: '2026-12-10T09:30:00Z',
    steps: { 'Row-count manifest, encrypted dump and checksums': true }, jobs: { 'restore-rehearsal': 'success' },
  }
  await expect(executeStep(args)).rejects.toThrow('M6_BACKUP_EVIDENCE_MISSING')
  await expect(executeStep({ ...args, backupEvidence: { ...backup, head_sha: sourceSha, scope_version: 2 } })).rejects.toThrow('PLAN_COMMERCE_RECOVERY_NOT_PROVEN')
  await expect(executeStep({ ...args, backupEvidence: { ...backup, head_sha: 'b'.repeat(40), scope_version: 3 } })).rejects.toThrow('PLAN_COMMERCE_RECOVERY_NOT_PROVEN')
  await expect(executeStep({ ...args, backupEvidence: { ...backup, head_sha: sourceSha, scope_version: 3 } })).rejects.toThrow('FIXTURE_CONNECTION_BOUNDARY')
})

run('Release 02 changed contracts on an isolated PostgreSQL', () => {
  it('applies the protected SQL steps from an absent schema and enforces the changed decisions', async () => {
    if (new URL(url).hostname !== '127.0.0.1') throw new Error('Release 02 fixture requires a loopback PostgreSQL')
    const db = new pg.Client({ connectionString: url })
    await db.connect()
    const args = { root: process.cwd(), environment: 'ci', planId: loaded.plan.id, expectedDigest: loaded.digest, sourceSha, databaseUrl: url }
    const step = (stepId) => executeStep({ ...args, stepId, mode: 'apply' })
    const call = async (role, expression, params = []) => {
      await db.query('begin')
      try {
        await db.query(`set local role ${role}`)
        const result = (await db.query(`select ${expression} as result`, params)).rows[0].result
        await db.query('commit')
        return result
      } catch (error) {
        await db.query('rollback')
        throw error
      }
    }
    const staff = (expression, params) => call('dpg_admin_api', expression, params)
    const customer = (expression, params) => call('dpg_txn_intake', expression, params)
    try {
      await db.query(readFileSync('tests/commerce/mock-catalog.sql', 'utf8'))
      await db.query(`
        create role dpg_admin_api nologin noinherit;
        create role dpg_backup_reader nologin noinherit bypassrls;
        revoke dpg_order_intake from dpg_order_intake_login;
        create schema dpg_control;
        create table dpg_control.target_contract (
          project_name text, environment text, region text, production_data_allowed boolean, production_writes_allowed boolean, hard_database_ceiling_bytes bigint
        );
        insert into dpg_control.target_contract values ('dpg-release-ci','ci_synthetic','local',false,false,419430400);
      `)
      const initial = await checkPlan(args)
      expect(initial.steps.map(s => s.result)).toEqual(['ready', 'pending-dependency', 'pending-dependency', 'pending-dependency'])
      expect((await step('baseline')).result).toBe('applied')
      expect((await step('contracts')).result).toBe('applied')
      expect((await step('voucher')).result).toBe('applied')
      expect((await step('voucher')).result).toBe('already-applied')
      expect((await checkPlan(args)).steps.map(s => s.result)).toEqual(['applied', 'applied', 'applied', 'ready'])
      expect(await customer('dpg_txn.environment()')).toBe('production')
      expect(await staff('dpg_txn.admin_environment()')).toBeNull()
      expect(await call('dpg_backup_reader', 'has_table_privilege(\'dpg_txn.purchase\',\'SELECT\')')).toBe(true)
      expect(await call('dpg_backup_reader', 'has_function_privilege(\'dpg_txn.admin_environment()\',\'EXECUTE\')')).toBe(false)
      expect((await step('activate')).result).toBe('applied')
      expect((await step('activate')).result).toBe('already-applied')
      // Synthetic data below is confined to the throwaway container.
      expect(await staff('dpg_txn.admin_environment()')).toBe('production')
      const principal = createHash('sha256').update('release02-test').digest()
      expect((await customer('dpg_txn.session_bootstrap($1)', [principal])).ok).toBe(true)
      const contact = { name: 'Nguyen Van A', phone: '0966000001', address: '12 Le Loi, TP HCM' }
      const ip = 'a'.repeat(64)
      const newOrder = (voucher) => customer('dpg_txn.order_submit($1,$2,$3,$4::jsonb)', [principal, randomUUID(), ip, JSON.stringify({
        attemptId: randomUUID(), origin: 'cart', contact, lines: [{ sku: '1002', qty: 1 }],
        expected: { termsDigest: createHash('sha256').update(`v1|1002:1:1972800:${voucher}|1972800:${voucher}:${1972800 - voucher}`).digest('hex') },
      })])
      await db.query("insert into dpg_catalog.public_option_voucher values (1002, 1972800, 'single_use', 'retail_cart', null, now())")
      const equal = await newOrder(1972800)
      expect(equal.order).toMatchObject({ voucherVnd: 1972800, netVnd: 0, payableVnd: null })
      const confirm = await staff('dpg_txn.admin_order_confirm_fees($1,0,0,$2)', [equal.order.code, 'test-staff'])
      expect(confirm.order.payableVnd).toBe(0)
      expect(await staff('dpg_txn.admin_order_issue_instruction($1,$2,$3)', [equal.order.code, confirm.version, 'test-staff'])).toMatchObject({ code: 'STATE_NOT_ALLOWED' })
      await db.query('delete from dpg_catalog.public_option_voucher where sku_id=1002')
      const order = (await newOrder(0)).order
      expect(await staff('dpg_txn.admin_order_set_status($1,$2,0,$3)', [order.code, 'cancelled', 'test-staff'])).toMatchObject({ code: 'STATE_NOT_ALLOWED' })
      const fees = await staff('dpg_txn.admin_order_confirm_fees($1,1,0,$2)', [order.code, 'test-staff'])
      const instruction = await staff('dpg_txn.admin_order_issue_instruction($1,$2,$3)', [order.code, fees.version, 'test-staff'])
      const detail = await staff('dpg_txn.admin_order_get($1)', [order.code])
      const { id, issuedAt } = detail.order.transferInstruction
      const record = (amount, instructionId, receivedAt) => staff(
        "dpg_txn.admin_order_record_payment($1,'transfer',$2,'proof',$3,'test-staff',$4,$5)",
        [order.code, amount, instruction.version, instructionId, receivedAt],
      )
      expect(await record(1972800, id, issuedAt)).toMatchObject({ code: 'STATE_NOT_ALLOWED' })
      expect(await record(1972801, randomUUID(), issuedAt)).toMatchObject({ code: 'STATE_NOT_ALLOWED' })
      expect(await record(1972801, id, '2000-01-01T00:00:00Z')).toMatchObject({ code: 'STATE_NOT_ALLOWED' })
      const change = await customer('dpg_txn.order_change_request($1,$2,$3,$4,$5,$6)', [principal, randomUUID(), ip, order.code, 'change', 'adjust'])
      expect(change.ok).toBe(true)
      const refreshed = await staff('dpg_txn.admin_order_get($1)', [order.code])
      expect(await staff("dpg_txn.admin_change_resolve($1,$2,'accept_cancel','decision',null,$3,'test-staff')", [
        order.code, change.changeRequest.ref, refreshed.order.version,
      ])).toMatchObject({ code: 'STATE_NOT_ALLOWED' })
      expect(await record(1972801, id, issuedAt)).toMatchObject({ ok: true, order: { payment: 'recorded' } })
      const cancel = await customer('dpg_txn.order_change_request($1,$2,$3,$4,$5,$6)', [principal, randomUUID(), ip, order.code, 'cancel', 'cancel'])
      expect(cancel.ok).toBe(true)
      const paid = await staff('dpg_txn.admin_order_get($1)', [order.code])
      expect(await staff("dpg_txn.admin_change_resolve($1,$2,'accept_cancel','decision',null,$3,'test-staff')", [
        order.code, cancel.changeRequest.ref, paid.order.version,
      ])).toMatchObject({ code: 'STATE_NOT_ALLOWED' })
      const quote = await customer('dpg_txn.rfq_submit($1,$2,$3,$4::jsonb)', [principal, randomUUID(), ip, JSON.stringify({
        attemptId: randomUUID(), contact, lines: [{ sku: '1002', qty: 1 }],
      })])
      expect(quote.ok).toBe(true)
      const version = (await staff('dpg_txn.admin_rfq_get($1)', [quote.rfq.code])).rfq.version
      const issue = (expires) => staff("dpg_txn.admin_rfq_issue_version($1,$2::jsonb,0,'none',null,$3,'terms',$4,'test-staff')", [
        quote.rfq.code, JSON.stringify([{ sku: '1002', qty: 1, unitVnd: 100 }]), expires, version,
      ])
      expect(await issue(null)).toMatchObject({ code: 'VALIDATION_FAILED' })
      expect(await issue('2000-01-01T00:00:00Z')).toMatchObject({ code: 'VALIDATION_FAILED' })
      expect(await issue(new Date(Date.now() + 86_400_000).toISOString())).toMatchObject({ ok: true })
      expect((await executeStep({ ...args, stepId: 'activate', mode: 'rollback' })).result).toBe('rolled-back')
      expect(await staff('dpg_txn.admin_environment()')).toBeNull()
      expect((await db.query('select count(*)::int as n from dpg_txn.purchase')).rows[0].n).toBe(2)
    } finally {
      await db.end()
    }
  })
})
