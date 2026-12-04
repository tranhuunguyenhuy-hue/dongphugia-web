// @vitest-environment node
// Project CA (#618) M1.1: the reviewed release plan test-ca-m1-catalogue run through the REAL plan executor (environment `ci`, loopback only)
// on a throwaway database that imitates the TEST project: check -> apply -> already-applied -> drift detection -> rollback guards -> rollback.
// Skipped (reported) without a database URL. The plan creates cluster-wide roles, so this file owns the real dpg_catalog_* role names and every
// test starts from a fresh database. The plan's baseline fingerprint includes ALL cluster roles, so a role created concurrently by another test
// file would look like drift: each test is short and self-contained, and retried (the failure it can cause is a false 'drift', never a false pass).
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { lockCluster, unlockCluster } from './cluster-lock.mjs'
import { executeStep } from '../../release/plan-sql.mjs'
import { loadPlan } from '../../release/plan.mjs'
import { PLAN_ID } from './load-schema.mjs'

const ADMIN_PLAN = 'test-ca-m1-admin'
const FOUNDATION_PLAN = 'test-ca-m2-foundation'
const COMMERCIAL_PLAN = 'test-ca-m2-commercial'
const PUBLIC_READ_PLAN = 'test-ca-m2-public-read'
const D07_PLAN = 'test-ca-m2-d07-readiness'
const D07_ELIGIBILITY_PLAN = 'test-ca-m2-d07-eligibility'
const T10_PLAN = 'test-ca-m5-t10-part-eligibility'

const ADMIN_URL = process.env.CA_CANDIDATE_PG_URL || process.env.RELEASE_PLAN_TEST_DATABASE_URL || process.env.POSTGRES_SNAPSHOT_INTEGRATION_URL
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const SHA = 'a'.repeat(40)
const ROLES = ['dpg_catalog_rw', 'dpg_catalog_ro', 'dpg_catalog_other', 'ca_stray', 'ca_edge']
const dbName = `ca_m1_plan_${process.pid}`
const dbUrl = () => { const u = new URL(ADMIN_URL); u.pathname = `/${dbName}`; return u.toString() }
async function withClient(url, fn) { const c = new pg.Client({ connectionString: url }); await c.connect(); try { return await fn(c) } finally { await c.end() } }
const admin = (sql) => withClient(ADMIN_URL, (c) => c.query(sql))
const q = (sql, params) => withClient(dbUrl(), (c) => c.query(sql, params))
const S1 = 'create-catalogue'
const S2 = 'create-contracts'
const HASH = "select count(*)::int n, md5(string_agg(sku, '|' order by id)) h from dpg_app.products"
const RETRY = { retry: 2, timeout: 60000 }

async function dropAll() {
  await admin(`drop database if exists ${dbName} with (force)`).catch(() => undefined)
  for (const r of ROLES) await admin(`drop role if exists ${r}`).catch(() => undefined)
}
// A fresh database that imitates TEST: target contract, a stand-in for the pre-existing application namespace, and a stray role for negative tests.
async function fresh(fn) {
  await dropAll()
  await admin(`create database ${dbName}`)
  await q(`
    create schema dpg_control;
    create table dpg_control.target_contract (project_name text, region text, environment text, production_data_allowed boolean, production_writes_allowed boolean, hard_database_ceiling_bytes bigint);
    insert into dpg_control.target_contract values ('dpg-release-ci', 'local', 'ci_synthetic', false, false, ${400 * 1048576});
    create schema dpg_app;
    create table dpg_app.products (id serial primary key, sku text not null);
    insert into dpg_app.products (sku) values ('LEGACY-1'), ('LEGACY-2');`)
  await admin('create role ca_stray nologin')
  try { return await fn() } finally { await dropAll() }
}

// The plan's pilot-derived predicates name the PostgreSQL 17 privilege MAINTAIN (TEST and CI run 17). On an older local server only that word is dropped.
const connect = async (url) => {
  const c = new pg.Client({ connectionString: url, application_name: 'dpg-release-plan', statement_timeout: 120000 })
  await c.connect()
  if (Number((await c.query('show server_version_num')).rows[0].server_version_num) < 170000) {
    const orig = c.query.bind(c)
    c.query = (sql, ...a) => orig(typeof sql === 'string' ? sql.replaceAll(',MAINTAIN', '') : sql, ...a)
  }
  return c
}

describe.skipIf(!ADMIN_URL)('M1.1 release plan test-ca-m1-catalogue on isolated PostgreSQL (real executor, environment ci)', () => {
  const digest = ADMIN_URL ? loadPlan(ROOT, PLAN_ID).digest : ''
  const run = (stepId, mode = 'apply', over = {}) => executeStep({ root: ROOT, environment: 'ci', planId: PLAN_ID, stepId, expectedDigest: digest, mode, databaseUrl: dbUrl(), sourceSha: SHA, runId: '1', connect, ...over })
  const applyAll = async () => { expect((await run(S1)).result).toBe('applied'); expect((await run(S2)).result).toBe('applied') }
  const run2 = (stepId, mode = 'apply', over = {}) => executeStep({ root: ROOT, environment: 'ci', planId: ADMIN_PLAN, stepId, expectedDigest: loadPlan(ROOT, ADMIN_PLAN).digest, mode, databaseUrl: dbUrl(), sourceSha: SHA, runId: '2', connect, ...over })
  const run4 = (stepId, mode = 'apply', over = {}) => executeStep({ root: ROOT, environment: 'ci', planId: COMMERCIAL_PLAN, stepId, expectedDigest: loadPlan(ROOT, COMMERCIAL_PLAN).digest, mode, databaseUrl: dbUrl(), sourceSha: SHA, runId: '4', connect, ...over })
  const run5 = (stepId, mode = 'apply', over = {}) => executeStep({ root: ROOT, environment: 'ci', planId: PUBLIC_READ_PLAN, stepId, expectedDigest: loadPlan(ROOT, PUBLIC_READ_PLAN).digest, mode, databaseUrl: dbUrl(), sourceSha: SHA, runId: '5', connect, ...over })
  const run6 = (stepId, mode = 'apply', over = {}) => executeStep({ root: ROOT, environment: 'ci', planId: D07_PLAN, stepId, expectedDigest: loadPlan(ROOT, D07_PLAN).digest, mode, databaseUrl: dbUrl(), sourceSha: SHA, runId: '6', connect, ...over })
  const run7 = (stepId, mode = 'apply', over = {}) => executeStep({ root: ROOT, environment: 'ci', planId: T10_PLAN, stepId, expectedDigest: loadPlan(ROOT, T10_PLAN).digest, mode, databaseUrl: dbUrl(), sourceSha: SHA, runId: '9', connect, ...over })
  const run3 = (stepId, mode = 'apply', over = {}) => executeStep({ root: ROOT, environment: 'ci', planId: FOUNDATION_PLAN, stepId, expectedDigest: loadPlan(ROOT, FOUNDATION_PLAN).digest, mode, databaseUrl: dbUrl(), sourceSha: SHA, runId: '3', connect, ...over })
  let lock
  beforeAll(async () => { lock = await lockCluster(ADMIN_URL) }, 120000)
  afterAll(async () => { await dropAll(); await unlockCluster(lock) })

  it('plan shape: two ordered steps, TEST-only, privileged', () => {
    const { plan } = loadPlan(ROOT, PLAN_ID)
    expect(plan.test_only).toBe(true)
    expect(plan.steps.map((s) => [s.id, s.depends_on, s.privileged])).toEqual([[S1, [], true], [S2, [S1], true]])
  })

  it('order and apply: step 2 waits for step 1; objects exist; the pre-existing namespace is untouched; re-apply is idempotent; a changed digest is refused', RETRY, () => fresh(async () => {
    expect((await run(S1, 'check')).result).toBe('ready')
    expect((await run(S2, 'check')).result).toBe('drift') // dependency not applied yet: its precheck describes a future state
    await expect(run(S2)).rejects.toThrow('PLAN_DEPENDENCY_NOT_APPLIED')
    const before = (await q(HASH)).rows[0]
    await applyAll()
    const t = (await q(`select (select count(*)::int from pg_class c where c.relnamespace = 'dpg_catalog'::regnamespace and c.relkind = 'r') tables,
      (select count(*)::int from pg_class c where c.relnamespace = 'dpg_catalog'::regnamespace and c.relkind = 'v') views,
      (select count(*)::int from pg_policy) policies,
      (select count(*)::int from pg_class c where c.relnamespace = 'dpg_catalog'::regnamespace and c.relkind = 'r' and c.relrowsecurity) rls,
      (select count(*)::int from dpg_catalog.brand) brands`)).rows[0]
    expect(t).toEqual({ tables: 13, views: 5, policies: 13, rls: 13, brands: 2 })
    expect((await q(HASH)).rows[0]).toEqual(before)
    expect((await run(S1, 'check')).result).toBe('applied')
    expect((await run(S2, 'check')).result).toBe('applied')
    expect((await run(S1)).result).toBe('already-applied')
    await expect(run(S1, 'apply', { expectedDigest: 'f'.repeat(64) })).rejects.toThrow('PLAN_DIGEST_MISMATCH')
  }))

  it('role boundaries: the read-only role sees only the public views; the writer role writes tables and reads all views; neither reaches the legacy namespace', RETRY, () => fresh(async () => {
    await applyAll()
    await withClient(dbUrl(), async (c) => {
      await c.query('set role dpg_catalog_ro')
      for (const v of ['public_option', 'public_card', 'public_code_lookup']) await expect(c.query(`select count(*) from dpg_catalog.${v}`)).resolves.toBeTruthy()
      for (const t of ['product', 'sku', 'price', 'media', 'eligibility_exception', 'sku_readiness', 'sku_eligibility']) {
        await expect(c.query(`select count(*) from dpg_catalog.${t}`)).rejects.toThrow(/permission denied/)
      }
      await expect(c.query(`insert into dpg_catalog.brand values ('X','X')`)).rejects.toThrow(/permission denied/)
      await expect(c.query('select count(*) from dpg_app.products')).rejects.toThrow(/permission denied/)
      await c.query('reset role')
      await c.query('set role dpg_catalog_rw')
      await c.query(`insert into dpg_catalog.source_document(brand, market, kind, authority, url, content_sha256) values ('TOTO','VN','product_page','manufacturer','https://example.invalid/x','${'1'.repeat(64)}')`)
      for (const v of ['sku_readiness', 'sku_eligibility', 'public_card']) await expect(c.query(`select count(*) from dpg_catalog.${v}`)).resolves.toBeTruthy()
      await expect(c.query('select count(*) from dpg_app.products')).rejects.toThrow(/permission denied/)
      await expect(c.query('truncate dpg_catalog.product')).rejects.toThrow(/permission denied/)
      await expect(c.query('create table dpg_catalog.evil (id int)')).rejects.toThrow(/permission denied/)
      await c.query('reset role')
    })
  }))

  it('the database refuses a placeholder code, a brand/market mismatch, an unknown permit and a manufacturer-verification claim', RETRY, () => fresh(async () => {
    await applyAll()
    await q(`insert into dpg_catalog.product(brand, market, product_key, kind) values ('TOTO','VN','P1','item')`)
    const pid = (await q(`select id from dpg_catalog.product where product_key = 'P1'`)).rows[0].id
    await expect(q(`insert into dpg_catalog.sku(product_id, brand, market, mfr_code) values (${pid}, 'TOTO', 'VN', 'TLG01309BB#PARENT')`)).rejects.toThrow(/check constraint/)
    await expect(q(`insert into dpg_catalog.sku(product_id, brand, market, mfr_code) values (${pid}, 'INAX', 'VN', 'X1')`)).rejects.toThrow(/foreign key/)
    await q(`insert into dpg_catalog.sku(product_id, brand, market, mfr_code) values (${pid}, 'TOTO', 'VN', 'X1')`)
    const sid = (await q(`select id from dpg_catalog.sku where mfr_code = 'X1'`)).rows[0].id
    await expect(q(`insert into dpg_catalog.eligibility_exception(sku_id, permits, reviewer, reason, evidence_url, claims_manufacturer_verification) values (${sid}, '{list}', 'r', 'why', 'https://e', true)`)).rejects.toThrow(/check constraint/)
    await expect(q(`insert into dpg_catalog.eligibility_exception(sku_id, permits, reviewer, reason, evidence_url) values (${sid}, '{publish}', 'r', 'why', 'https://e')`)).rejects.toThrow(/check constraint/)
  }))

  it('drift detection: a stray grant or a change to a pre-existing object makes the postcheck fail, and clears when reverted', RETRY, () => fresh(async () => {
    await applyAll()
    await q('grant select on dpg_catalog.price to ca_stray')
    expect((await run(S1, 'check')).result).toBe('drift')
    await q('revoke select on dpg_catalog.price from ca_stray')
    expect((await run(S1, 'check')).result).toBe('applied')
    await q('grant usage on schema dpg_catalog to ca_stray')
    expect((await run(S2, 'check')).result).toBe('drift')
    await q('revoke usage on schema dpg_catalog from ca_stray')
    await q('grant select on dpg_catalog.public_card to ca_stray')
    expect((await run(S2, 'check')).result).toBe('drift') // a view grant outside the two catalogue roles
    await q('revoke select on dpg_catalog.public_card from ca_stray')
    await q('alter table dpg_app.products add column note text')
    expect((await run(S1, 'check')).result).toBe('drift') // the baseline fingerprint of a pre-existing relation changed
    await q('alter table dpg_app.products drop column note')
    expect((await run(S1, 'check')).result).toBe('applied')
    expect((await run(S2, 'check')).result).toBe('applied')
  }))

  it('rollback: refused while a dependent step is applied or any table holds data; clean afterwards', RETRY, () => fresh(async () => {
    await applyAll()
    await q(`insert into dpg_catalog.product(brand, market, product_key, kind) values ('TOTO','VN','P1','item')`)
    await expect(run(S1, 'rollback')).rejects.toThrow('PLAN_ROLLBACK_DEPENDENTS_STILL_APPLIED')
    expect((await run(S2, 'rollback')).result).toBe('rolled-back')
    expect((await q(`select count(*)::int n from pg_class where relnamespace = 'dpg_catalog'::regnamespace and relkind = 'v'`)).rows[0].n).toBe(0)
    await expect(run(S1, 'rollback')).rejects.toThrow(/CATALOG_ROLLBACK_REFUSED_TABLE_NOT_EMPTY/)
    await q('delete from dpg_catalog.product')
    expect((await run(S1, 'rollback')).result).toBe('rolled-back')
    const left = (await q(`select (select count(*)::int from pg_namespace where nspname = 'dpg_catalog') ns, (select count(*)::int from pg_roles where rolname like 'dpg\\_catalog\\_%') roles`)).rows[0]
    expect(left).toEqual({ ns: 0, roles: 0 })
    expect((await q('select count(*)::int n from dpg_app.products')).rows[0].n).toBe(2)
    await applyAll() // and the plan can be applied again after a clean rollback
  }))

  it('a pre-existing dpg_catalog* role blocks the first step (fail closed), and the plan still applies after it is removed', RETRY, () => fresh(async () => {
    await admin('create role dpg_catalog_other nologin')
    expect((await run(S1, 'check')).result).toBe('drift')
    await expect(run(S1)).rejects.toThrow('PLAN_PRECHECK_FAILED_DRIFT')
    await admin('drop role dpg_catalog_other')
    await applyAll()
  }))

  it('M1.4 admin plan: needs plan 1; stage table and SET-only grant apply; the login role elevates only inside a transaction; rollback is ordered and guarded', RETRY, () => fresh(async () => {
    expect((await run2('create-stage', 'check')).result).toBe('drift') // plan 1 not applied: its ledger rows are missing
    await applyAll()
    expect((await run2('create-stage', 'check')).result).toBe('ready')
    await expect(run2('grant-admin-set')).rejects.toThrow('PLAN_DEPENDENCY_NOT_APPLIED')
    expect((await run2('create-stage')).result).toBe('applied')
    expect((await run2('grant-admin-set')).result).toBe('applied')
    expect((await run2('create-stage')).result).toBe('already-applied')
    const t = (await q(`select (select count(*)::int from pg_class c where c.relnamespace = 'dpg_catalog'::regnamespace and c.relkind = 'r') tables,
      (select count(*)::int from pg_class c where c.relnamespace = 'dpg_catalog'::regnamespace and c.relkind = 'r' and c.relrowsecurity) rls,
      (select count(*)::int from pg_auth_members m join pg_roles r on r.oid = m.roleid where r.rolname = 'dpg_catalog_rw' and m.set_option and not m.inherit_option and not m.admin_option) set_only`)).rows[0]
    expect(t).toEqual({ tables: 14, rls: 14, set_only: 1 })
    // an unrelated login role with the same SET-only grant has no standing access and elevates only with SET LOCAL ROLE
    await admin('create role ca_edge nologin')
    await q('grant dpg_catalog_rw to ca_edge with set true, inherit false')
    await withClient(dbUrl(), async (c) => {
      await c.query('set session authorization ca_edge')
      await expect(c.query('select count(*) from dpg_catalog.import_stage')).rejects.toThrow(/permission denied/)
      await c.query('begin')
      await c.query('set local role dpg_catalog_rw')
      await c.query(`insert into dpg_catalog.import_stage(upload_id, seq, total, payload) values (gen_random_uuid(), 0, 1, 'abc')`)
      await expect(c.query(`insert into dpg_catalog.import_stage(upload_id, seq, total, payload) values (gen_random_uuid(), 0, 1, repeat('x', 600001))`)).rejects.toThrow(/check constraint/)
      await c.query('rollback')
      await expect(c.query('select count(*) from dpg_catalog.import_stage')).rejects.toThrow(/permission denied/)
    })
    await q('revoke dpg_catalog_rw from ca_edge')
    await admin('drop role ca_edge') // the plan baseline includes every cluster role: leave none behind
    // supersession: plan 1's own postcheck (13 tables) now reports drift; plan 2's checks are the live ones
    expect((await run(S1, 'check')).result).toBe('drift')
    expect((await run2('create-stage', 'check')).result).toBe('applied')
    expect((await run2('grant-admin-set', 'check')).result).toBe('applied')
    await q(`insert into dpg_catalog.import_stage(upload_id, seq, total, payload) values (gen_random_uuid(), 0, 1, 'abc')`)
    await expect(run2('create-stage', 'rollback')).rejects.toThrow('PLAN_ROLLBACK_DEPENDENTS_STILL_APPLIED')
    expect((await run2('grant-admin-set', 'rollback')).result).toBe('rolled-back')
    await expect(run2('create-stage', 'rollback')).rejects.toThrow(/STAGE_ROLLBACK_REFUSED_TABLE_NOT_EMPTY/)
    await q('delete from dpg_catalog.import_stage')
    expect((await run2('create-stage', 'rollback')).result).toBe('rolled-back')
    expect((await q(`select count(*)::int n from pg_class where relnamespace = 'dpg_catalog'::regnamespace and relkind = 'r'`)).rows[0].n).toBe(13)
  }))
  it('M2.1 foundation plan: needs plans 1 and 2; ten tables, media metadata and two views apply; roles stay least-privilege; rollback is ordered and guarded', RETRY, () => fresh(async () => {
    expect((await run3('create-tables', 'check')).result).toBe('drift') // earlier plans not applied
    await applyAll()
    await expect(run3('create-tables')).rejects.toThrow() // plan 2 missing: the dependency of the foundation plan is its own precheck
    expect((await run2('create-stage')).result).toBe('applied')
    expect((await run2('grant-admin-set')).result).toBe('applied')
    expect((await run3('create-tables', 'check')).result).toBe('ready')
    await expect(run3('create-views')).rejects.toThrow('PLAN_DEPENDENCY_NOT_APPLIED')
    expect((await run3('create-tables')).result).toBe('applied')
    expect((await run3('create-views')).result).toBe('applied')
    expect((await run3('create-tables')).result).toBe('already-applied')
    const t = (await q(`select (select count(*)::int from pg_class c where c.relnamespace = 'dpg_catalog'::regnamespace and c.relkind = 'r') tables,
      (select count(*)::int from pg_class c where c.relnamespace = 'dpg_catalog'::regnamespace and c.relkind = 'r' and c.relrowsecurity) rls,
      (select count(*)::int from pg_proc p where p.pronamespace = 'dpg_catalog'::regnamespace) routines,
      (select count(*)::int from information_schema.columns where table_schema = 'dpg_catalog' and table_name = 'media' and column_name in ('kind','hero_grade','derivative_of','sha256','width','height','bytes','has_alpha','aspect','storage_ref','verified','batch_id')) media_cols`)).rows[0]
    expect(t).toEqual({ tables: 24, rls: 24, routines: 0, media_cols: 12 })
    // role boundaries: the writer reads the views and writes the tables; the read-only role reaches none of them
    const as = async (role, fn) => withClient(dbUrl(), async (c) => { await c.query('begin'); await c.query(`set local role ${role}`); try { return await fn(c) } finally { await c.query('rollback') } })
    await as('dpg_catalog_rw', async (c) => {
      await c.query(`insert into dpg_catalog.attribute_def (key, label_vi, scope, value_type) values ('drain_center', 'Tâm xả', 'sku', 'number')`)
      expect((await c.query('select count(*)::int n from dpg_catalog.attribute_effective')).rows[0].n).toBe(0)
      expect((await c.query('select count(*)::int n from dpg_catalog.attribute_required')).rows[0].n).toBe(0)
    })
    await as('dpg_catalog_ro', async (c) => {
      for (const table of ['attribute_def', 'attribute_value', 'content', 'voucher', 'patch', 'attribute_effective', 'attribute_required']) {
        await c.query('savepoint s')
        await expect(c.query(`select count(*) from dpg_catalog.${table}`), table).rejects.toThrow(/permission denied/)
        await c.query('rollback to savepoint s')
      }
    })
    // the database refuses malformed rows (constraint evidence the engine relies on)
    await as('dpg_catalog_rw', async (c) => {
      await c.query(`insert into dpg_catalog.attribute_def (key, label_vi, scope, value_type) values ('drain_center', 'Tâm xả', 'sku', 'number')`)
      await c.query('savepoint s1')
      await expect(c.query(`insert into dpg_catalog.attribute_def (key, label_vi, scope, value_type) values ('Bad Key', 'x', 'sku', 'text')`)).rejects.toThrow(/check constraint/)
      await c.query('rollback to savepoint s1')
      await c.query('savepoint s2')
      await expect(c.query(`insert into dpg_catalog.attribute_def (key, label_vi, scope, value_type) values ('mode', 'x', 'sku', 'enum')`)).rejects.toThrow(/check constraint/) // an enum needs its values
      await c.query('rollback to savepoint s2')
    })
    // postchecks stay green after both steps; the previous plan's own check is superseded
    expect((await run3('create-tables', 'check')).result).toBe('applied')
    expect((await run3('create-views', 'check')).result).toBe('applied')
    expect((await run2('create-stage', 'check')).result).toBe('drift')
    // rollback: ordered (views first), refused while a new table holds data or media metadata is in use, never drops the schema
    await expect(run3('create-tables', 'rollback')).rejects.toThrow('PLAN_ROLLBACK_DEPENDENTS_STILL_APPLIED')
    expect((await run3('create-views', 'rollback')).result).toBe('rolled-back')
    await q(`insert into dpg_catalog.attribute_def (key, label_vi, scope, value_type) values ('drain_center', 'Tâm xả', 'sku', 'number')`)
    await expect(run3('create-tables', 'rollback')).rejects.toThrow(/M2_FOUNDATION_ROLLBACK_REFUSED_TABLE_NOT_EMPTY:attribute_def/)
    await q('delete from dpg_catalog.attribute_def')
    expect((await run3('create-tables', 'rollback')).result).toBe('rolled-back')
    expect((await q(`select count(*)::int n from pg_class where relnamespace = 'dpg_catalog'::regnamespace and relkind = 'r'`)).rows[0].n).toBe(14)
    expect((await q(`select count(*)::int n from information_schema.columns where table_schema = 'dpg_catalog' and table_name = 'media' and column_name = 'hero_grade'`)).rows[0].n).toBe(0)
  }))

  it('M2 D01 commercial plan: needs the foundation plan; one additive step adds the history table; least-privilege roles; the rollback is guarded', RETRY, () => fresh(async () => {
    await applyAll()
    expect((await run2('create-stage')).result).toBe('applied')
    expect((await run2('grant-admin-set')).result).toBe('applied')
    expect((await run4('commercial-history', 'check')).result).toBe('drift') // the foundation plan is not applied yet
    expect((await run3('create-tables')).result).toBe('applied')
    expect((await run3('create-views')).result).toBe('applied')
    expect((await run4('commercial-history', 'check')).result).toBe('ready')
    expect((await run4('commercial-history')).result).toBe('applied')
    expect((await run4('commercial-history')).result).toBe('already-applied')
    const t = (await q(`select (select count(*)::int from pg_class c where c.relnamespace = 'dpg_catalog'::regnamespace and c.relkind = 'r') tables,
      (select count(*)::int from pg_class c where c.relnamespace = 'dpg_catalog'::regnamespace and c.relkind = 'r' and c.relrowsecurity) rls,
      (select count(*)::int from pg_proc p where p.pronamespace = 'dpg_catalog'::regnamespace) routines`)).rows[0]
    expect(t).toEqual({ tables: 25, rls: 25, routines: 0 })
    const as = async (role, fn) => withClient(dbUrl(), async (c) => { await c.query('begin'); await c.query(`set local role ${role}`); try { return await fn(c) } finally { await c.query('rollback') } })
    await as('dpg_catalog_rw', async (c) => { expect((await c.query('select count(*)::int n from dpg_catalog.price_version')).rows[0].n).toBe(0) })
    await as('dpg_catalog_ro', async (c) => { await expect(c.query('select count(*) from dpg_catalog.price_version')).rejects.toThrow(/permission denied/) })
    expect((await run4('commercial-history', 'check')).result).toBe('applied')
    // the history table refuses a malformed observation; rollback is refused while it holds rows, then removes only the table
    await as('dpg_catalog_rw', async (c) => {
      await c.query('savepoint s1')
      await expect(c.query(`insert into dpg_catalog.price_version (sku_id, source, observed_at, legacy_product_id, outcome, applied) values (1, 'dpg_canonical', now(), 1, 'updated', true)`)).rejects.toThrow(/violates foreign key|violates check/) // no such SKU
      await c.query('rollback to savepoint s1')
    })
    await expect(run4('commercial-history', 'rollback')).resolves.toMatchObject({ result: 'rolled-back' })
    expect((await q(`select count(*)::int n from pg_class where relnamespace = 'dpg_catalog'::regnamespace and relkind = 'r'`)).rows[0].n).toBe(24)
  }))
  it('Foundation public-read plan: needs the commercial plan; unique exact option code and delivery-aware views; roles unchanged; a duplicate code blocks it; the rollback restores the M1 views', RETRY, () => fresh(async () => {
    await applyAll()
    expect((await run2('create-stage')).result).toBe('applied')
    expect((await run2('grant-admin-set')).result).toBe('applied')
    expect((await run3('create-tables')).result).toBe('applied')
    expect((await run3('create-views')).result).toBe('applied')
    expect((await run5('public-read-and-identity', 'check')).result).toBe('drift') // the commercial plan is not applied yet
    expect((await run4('commercial-history')).result).toBe('applied')
    // a duplicate exact option code (the rule the importer enforced in code only) blocks the step and nothing changes
    await q(`insert into dpg_catalog.brand (code, name) values ('TOTO', 'TOTO') on conflict do nothing`)
    await q(`insert into dpg_catalog.product (brand, market, product_key, kind, type48) values ('TOTO', 'VN', 'DUP-CARD', 'item', 'T04.01')`)
    await q(`insert into dpg_catalog.sku (product_id, brand, market, mfr_code) select id, brand, market, 'DUP-1' from dpg_catalog.product where product_key = 'DUP-CARD'`)
    await q(`insert into dpg_catalog.sku (product_id, brand, market, mfr_code) select id, brand, market, 'DUP-1' from dpg_catalog.product where product_key = 'DUP-CARD'`)
    expect((await run5('public-read-and-identity', 'check')).result).toBe('drift')
    await expect(run5('public-read-and-identity')).rejects.toThrow()
    expect((await q(`select to_regclass('dpg_catalog.sku_brand_market_code_uq') as i`)).rows[0].i).toBeNull()
    await q(`delete from dpg_catalog.sku where id = (select max(id) from dpg_catalog.sku)`)
    expect((await run5('public-read-and-identity', 'check')).result).toBe('ready')
    expect((await run5('public-read-and-identity')).result).toBe('applied')
    expect((await run5('public-read-and-identity')).result).toBe('already-applied')
    const cols = async (v) => (await q(`select column_name c from information_schema.columns where table_schema = 'dpg_catalog' and table_name = $1`, [v])).rows.map((r) => r.c)
    expect(await cols('public_option')).toEqual(expect.arrayContaining(['image_url', 'image_state']))
    expect(await cols('public_card')).toEqual(expect.arrayContaining(['image_url', 'image_state', 'image_sku_id']))
    await expect(q(`insert into dpg_catalog.sku (product_id, brand, market, mfr_code) select id, brand, market, 'DUP-1' from dpg_catalog.product where product_key = 'DUP-CARD'`)).rejects.toThrow(/sku_brand_market_code_uq/)
    const t = (await q(`select (select count(*)::int from pg_class c where c.relnamespace = 'dpg_catalog'::regnamespace and c.relkind = 'r') tables, (select count(*)::int from pg_class c where c.relnamespace = 'dpg_catalog'::regnamespace and c.relkind = 'r' and c.relrowsecurity) rls, (select count(*)::int from pg_proc p where p.pronamespace = 'dpg_catalog'::regnamespace) routines`)).rows[0]
    expect(t).toEqual({ tables: 25, rls: 25, routines: 0 }) // no new table, RLS everywhere, still no routine
    const as = async (role, fn) => withClient(dbUrl(), async (c) => { await c.query('begin'); await c.query(`set local role ${role}`); try { return await fn(c) } finally { await c.query('rollback') } })
    await as('dpg_catalog_ro', async (c) => {
      expect((await c.query('select count(*)::int n from dpg_catalog.public_option')).rows[0].n).toBe(0)
      expect((await c.query('select count(*)::int n from dpg_catalog.public_card')).rows[0].n).toBe(0)
      await expect(c.query('select count(*) from dpg_catalog.sku')).rejects.toThrow(/permission denied/)
    })
    expect((await run5('public-read-and-identity', 'check')).result).toBe('applied')
    await expect(run5('public-read-and-identity', 'rollback')).resolves.toMatchObject({ result: 'rolled-back' })
    expect((await q(`select to_regclass('dpg_catalog.sku_brand_market_code_uq') as i`)).rows[0].i).toBeNull()
    expect(await cols('public_option')).not.toContain('image_state')
    await as('dpg_catalog_ro', async (c) => { expect((await c.query('select count(*)::int n from dpg_catalog.public_option')).rows[0].n).toBe(0) }) // the M1 grants survived the restore
  }))
  it('Foundation R3 D07 plan: needs the public-read plan; specs/dimensions/essentials stop being a listing blocker, nothing else moves; roles, grants and tables unchanged; the rollback restores the M1 rule exactly', RETRY, () => fresh(async () => {
    await applyAll()
    expect((await run2('create-stage')).result).toBe('applied')
    expect((await run2('grant-admin-set')).result).toBe('applied')
    expect((await run3('create-tables')).result).toBe('applied')
    expect((await run3('create-views')).result).toBe('applied')
    expect((await run4('commercial-history')).result).toBe('applied')
    expect((await run6('d07-readiness', 'check')).result).toBe('drift') // the public-read plan is not applied yet
    expect((await run5('public-read-and-identity')).result).toBe('applied')
    const cols = async () => (await q(`select column_name c from information_schema.columns where table_schema = 'dpg_catalog' and table_name = 'sku_readiness' order by ordinal_position`)).rows.map((r) => r.c)
    const colsBefore = await cols()
    expect(colsBefore).toHaveLength(22)
    // fixtures: one option per verdict. Every option is an ACTIVE exact option of a current item with a name unless the case says otherwise.
    await q(`insert into dpg_catalog.brand (code, name) values ('TOTO', 'TOTO') on conflict do nothing`)
    const mk = async (code, { status = 'active', lifecycle = 'current', media = true, specs = false, essentials = true, type48 = 'T04.01' } = {}) => {
      await q(`insert into dpg_catalog.product (brand, market, product_key, official_title, kind, type48, lifecycle) values ('TOTO', 'VN', $1, $1, 'item', $2, $3)`, [code, type48, lifecycle])
      await q(`insert into dpg_catalog.sku (product_id, brand, market, mfr_code, status, specs, essential_missing) select id, brand, market, $1, $2, $3::jsonb, $4::text[] from dpg_catalog.product where product_key = $1`, [code, status, specs ? '[{"k":"v"}]' : '[]', essentials ? '{}' : '{flow}'])
      if (media) await q(`insert into dpg_catalog.media (sku_id, url, source, rights, role, status) select id, 'https://dpg-products.b-cdn.net/d07/x.jpg', 'dpg_cdn', 'dpg_existing', 'photo', 'selected' from dpg_catalog.sku where mfr_code = $1`, [code])
    }
    await mk('D07-BARE', { essentials: false }) // no specs, no dimensions, essentials marker NOT clear: listable only after the correction
    await mk('D07-FULL', { specs: true }) // listed before and after
    await mk('D07-NOIMG', { media: false }) // never listed: no image
    await mk('D07-HELD', { status: 'held' }) // never listed: not active
    await mk('D07-ARCH', { lifecycle: 'archived' }) // never listed: archived item
    await mk('D07-NOTYPE', { type48: null }) // never listed: no type
    const asRo = async (fn) => withClient(dbUrl(), async (c) => { await c.query('begin'); await c.query('set local role dpg_catalog_ro'); try { return await fn(c) } finally { await c.query('rollback') } })
    const listed = async () => asRo(async (c) => (await c.query('select mfr_code from dpg_catalog.public_option order by mfr_code')).rows.map((r) => r.mfr_code))
    expect(await listed()).toEqual(['D07-FULL']) // M1 rule: the bare option is blocked by specs/dimensions and the essentials marker
    const sig = async () => (await q(`select md5(string_agg(c.relname || ':' || pg_get_userbyid(c.relowner) || ':' || coalesce(c.relacl::text, '') || ':' || coalesce(c.reloptions::text, ''), '|' order by c.relname)) h from pg_class c where c.relnamespace = 'dpg_catalog'::regnamespace and c.relkind in ('r', 'v')`)).rows[0].h
    const sigBefore = await sig()
    expect((await run6('d07-readiness', 'check')).result).toBe('ready')
    expect((await run6('d07-readiness')).result).toBe('applied')
    expect((await run6('d07-readiness')).result).toBe('already-applied')
    expect((await run6('d07-readiness', 'check')).result).toBe('applied')
    expect(await cols()).toEqual(colsBefore) // same 22 columns, same order
    expect(await listed()).toEqual(['D07-BARE', 'D07-FULL']) // ONLY the optional facts stopped blocking: image, status, lifecycle and type still do
    const flags = (await q(`select mfr_code, specs_any, essentials_ok, data_ready from dpg_catalog.sku_readiness where mfr_code like 'D07-%' order by mfr_code`)).rows
    expect(flags.filter((r) => r.data_ready).map((r) => r.mfr_code)).toEqual(['D07-BARE', 'D07-FULL'])
    expect(flags.find((r) => r.mfr_code === 'D07-BARE')).toMatchObject({ specs_any: false, essentials_ok: false }) // the signals are still reported, they just do not gate
    expect(await sig()).toBe(sigBefore) // owners, grants, options of every table and view unchanged
    const t = (await q(`select (select count(*)::int from pg_class c where c.relnamespace = 'dpg_catalog'::regnamespace and c.relkind = 'r') tables, (select count(*)::int from pg_class c where c.relnamespace = 'dpg_catalog'::regnamespace and c.relkind = 'r' and c.relrowsecurity) rls, (select count(*)::int from pg_proc p where p.pronamespace = 'dpg_catalog'::regnamespace) routines`)).rows[0]
    expect(t).toEqual({ tables: 25, rls: 25, routines: 0 })
    await asRo(async (c) => { await expect(c.query('select count(*) from dpg_catalog.sku_readiness')).rejects.toThrow(/permission denied/) })
    await expect(run6('d07-readiness', 'rollback')).resolves.toMatchObject({ result: 'rolled-back' })
    expect(await listed()).toEqual(['D07-FULL']) // the M1 rule is back exactly
    expect(await sig()).toBe(sigBefore)
    expect((await run6('d07-readiness', 'check')).result).toBe('ready')
  }))
  it('D07 eligibility removes hidden options from Cards and code lookup and restores them on rollback', RETRY, () => fresh(async () => {
    await applyAll()
    await run2('create-stage')
    await run2('grant-admin-set')
    await run3('create-tables')
    await run3('create-views')
    await run4('commercial-history')
    await run5('public-read-and-identity')
    await run6('d07-readiness')
    const planId = 'test-ca-m2-d07-eligibility'
    const step = (mode) => executeStep({ root: ROOT, environment: 'ci', planId, stepId: 'd07-eligibility', expectedDigest: loadPlan(ROOT, planId).digest, mode, databaseUrl: dbUrl(), sourceSha: SHA, runId: '7', connect })
    await q(`insert into dpg_catalog.brand (code, name) values ('INAX','INAX') on conflict do nothing;
      insert into dpg_catalog.source_document (brand,market,kind,authority,url,content_sha256)
        values ('INAX','VN','legacy_export','dpg_legacy','https://example.invalid/d07',repeat('a',64));
      insert into dpg_catalog.product (brand,market,product_key,official_title,kind,type48,lifecycle,source_document_id)
        select brand,market,'TEST-CARD','Test','item','T04.01','current',id from dpg_catalog.source_document;
      insert into dpg_catalog.sku (brand,market,product_id,mfr_code,status)
        select p.brand,p.market,p.id,k,'active' from dpg_catalog.product p cross join unnest(array['GOOD','HOTLINK','CONFLICT']) k;
      insert into dpg_catalog.code (sku_id,brand,market,raw_code,code_key,role)
        select id,brand,market,mfr_code,mfr_code,'primary' from dpg_catalog.sku;
      insert into dpg_catalog.media (sku_id,url,source,rights,role,status)
        select id,case when mfr_code='HOTLINK' then 'https://example.invalid/x.jpg' else 'https://dpg-products.b-cdn.net/x.jpg' end,
          'dpg_cdn','dpg_existing','photo','selected' from dpg_catalog.sku;
      insert into dpg_catalog.price (sku_id,source,legacy_product_id,price,basis)
        select id,'dpg_manual',1,500,'exact' from dpg_catalog.sku where mfr_code='CONFLICT';
      insert into dpg_catalog.attribute_def (key,label_vi,scope,value_type) values ('demo','Demo','sku','text');
      insert into dpg_catalog.attribute_value (sku_id,attribute_key,source,state)
        select id,'demo','official_page','conflict' from dpg_catalog.sku where mfr_code='CONFLICT'`)
    expect((await step('check')).result).toBe('ready')
    expect((await step('apply')).result).toBe('applied')
    expect((await step('apply')).result).toBe('already-applied')
    const codes = async () => (await q('select raw_code from dpg_catalog.public_code_lookup order by raw_code')).rows.map(row => row.raw_code)
    expect(await codes()).toEqual(['GOOD'])
    expect((await q('select option_count, price_min, can_buy, can_quote from dpg_catalog.public_card')).rows).toEqual([{ option_count: 1, price_min: null, can_buy: false, can_quote: true }])
    await q(`insert into dpg_catalog.attribute_value (product_id,attribute_key,source,state)
        select id,'demo','official_page','conflict' from dpg_catalog.product`)
    expect(await codes()).toEqual([])
    expect((await q('select product_id from dpg_catalog.public_card')).rows).toEqual([])
    expect((await step('rollback')).result).toBe('rolled-back')
    expect(await codes()).toEqual(['CONFLICT','GOOD','HOTLINK'])
    expect((await step('apply')).result).toBe('applied')
    expect(await codes()).toEqual([])
  }))

  it('M5 T10 part plan: exact T10 parts reach quote/card/code surfaces only with evidence, exact media and conflict-free identity; price alone enables buy; rollback restores D07', RETRY, () => fresh(async () => {
    await applyAll()
    await run2('create-stage')
    await run2('grant-admin-set')
    await run3('create-tables')
    await run3('create-views')
    await run4('commercial-history')
    await run5('public-read-and-identity')
    await run6('d07-readiness')
    const d07EligibilityStep = (mode = 'apply') => executeStep({ root: ROOT, environment: 'ci', planId: D07_ELIGIBILITY_PLAN, stepId: 'd07-eligibility', expectedDigest: loadPlan(ROOT, D07_ELIGIBILITY_PLAN).digest, mode, databaseUrl: dbUrl(), sourceSha: SHA, runId: '8', connect })
    expect((await d07EligibilityStep('check')).result).toBe('ready')
    expect((await d07EligibilityStep()).result).toBe('applied')

    await q(`insert into dpg_catalog.attribute_def (key,label_vi,scope,value_type) values ('t10_test','T10 test','sku','text')`)
    let legacyId = 930000
    const make = async (code, { kind = 'part', type48 = 'T10.01', lifecycle = 'current', status = 'active', source = true, media = 'sku', legacy = 'exact', attrConflict = false, codeConflict = false, priced = false } = {}) => {
      let sourceId = null
      if (source) sourceId = (await q(`insert into dpg_catalog.source_document (brand,market,kind,authority,url,content_sha256)
        values ('TOTO','VN','legacy_export','dpg_legacy',$1,$2) returning id`, [`https://example.invalid/${code}`, `${'a'.repeat(63)}${String((legacyId++ % 10))}`])).rows[0].id
      const product = (await q(`insert into dpg_catalog.product (brand,market,product_key,official_title,kind,type48,lifecycle,source_document_id)
        values ('TOTO','VN',$1,$1,$2,$3,$4,$5) returning id`, [code, kind, type48, lifecycle, sourceId])).rows[0]
      const sku = (await q(`insert into dpg_catalog.sku (brand,market,product_id,mfr_code,status) values ('TOTO','VN',$1,$2,$3) returning id`, [product.id, code, status])).rows[0]
      await q(`insert into dpg_catalog.code (sku_id,brand,market,raw_code,code_key,role) values ($1,'TOTO','VN',$2,$2,'primary')`, [sku.id, code])
      if (codeConflict) {
        const alias = `${code}-ALIAS`
        await q(`insert into dpg_catalog.code (sku_id,brand,market,raw_code,code_key,role) values ($1,'TOTO','VN',$2,$2,'page_title')`, [sku.id, alias])
        await q(`insert into dpg_catalog.code_conflict (brand,market,code_key,claimants,state) values ('TOTO','VN',$1,'["https://example.invalid/a","https://example.invalid/b"]'::jsonb,'open')`, [alias])
      }
      if (legacy !== 'none') await q(`insert into dpg_catalog.legacy_link (sku_id,legacy_product_id,legacy_slug,match,rule) values ($1,$2,$3,$4,'synthetic exactness fixture')`, [sku.id, legacyId++, code.toLowerCase(), legacy])
      if (media === 'sku') await q(`insert into dpg_catalog.media (sku_id,url,source,rights,role,status) values ($1,$2,'dpg_cdn','dpg_existing','photo','selected')`, [sku.id, `https://dpg-products.b-cdn.net/m5/${code}.jpg`])
      if (media === 'product') await q(`insert into dpg_catalog.media (product_id,url,source,rights,role,status) values ($1,$2,'dpg_cdn','dpg_existing','photo','selected')`, [product.id, `https://dpg-products.b-cdn.net/m5/${code}-generic.jpg`])
      if (attrConflict) await q(`insert into dpg_catalog.attribute_value (sku_id,attribute_key,source,state) values ($1,'t10_test','official_page','conflict')`, [sku.id])
      if (priced) await q(`insert into dpg_catalog.price (sku_id,source,legacy_product_id,price,basis) values ($1,'dpg_manual',$2,125000,'exact')`, [sku.id, legacyId++])
      return { productId: product.id, skuId: sku.id }
    }
    const safePrice = await make('M5-T10-PRICE', { priced: true })
    await make('M5-T10-QUOTE', { type48: 'T10.02' })
    await make('M5-T10-PRODUCT-IMAGE', { media: 'product' })
    await make('M5-T10-ATTRIBUTE-CONFLICT', { attrConflict: true })
    await make('M5-T10-CODE-CONFLICT', { codeConflict: true })
    await make('M5-T10-WRONG-TYPE', { type48: 'T09' })
    await make('M5-T10-ARCHIVED', { lifecycle: 'archived' })
    await make('M5-T10-HELD', { status: 'held' })
    await make('M5-T10-REVIEW-LINK', { legacy: 'review' })
    await make('M5-T10-NO-LINK', { legacy: 'none' })
    await make('M5-T10-NO-SOURCE', { source: false })
    await make('M5-T10-NO-IMAGE', { media: 'none' })
    await make('M5-NON-T10-PART', { type48: 'T01' })
    await make('M5-ITEM-COMPAT', { kind: 'item', type48: 'T04.01', legacy: 'none' })
    await make('M5-SET-COMPAT', { kind: 'set', type48: 'T05', legacy: 'none' })

    const shape = loadPlan(ROOT, T10_PLAN).plan
    expect(shape.test_only).toBe(true)
    expect(shape.steps.map((s) => [s.id, s.privileged])).toEqual([['t10-part-eligibility', true]])
    const step = (mode = 'apply') => run7('t10-part-eligibility', mode)
    expect((await step('check')).result).toBe('ready')
    const signature = async () => (await q(`select md5(string_agg(c.relname || ':' || pg_get_userbyid(c.relowner) || ':' || coalesce(c.relacl::text, '') || ':' || coalesce(c.reloptions::text, ''), '|' order by c.relname)) h from pg_class c where c.relnamespace = 'dpg_catalog'::regnamespace and c.relkind in ('r', 'v')`)).rows[0].h
    const sigBefore = await signature()
    expect((await step()).result).toBe('applied')
    expect((await step()).result).toBe('already-applied')
    expect((await step('check')).result).toBe('applied')
    expect(await signature()).toBe(sigBefore)

    const visible = (await q(`select mfr_code, priced, can_buy, can_quote, image_state, image_url from dpg_catalog.public_option order by mfr_code`)).rows
    expect(visible).toEqual(expect.arrayContaining([
      expect.objectContaining({ mfr_code: 'M5-T10-PRICE', priced: true, can_buy: true, can_quote: true, image_state: 'live_cdn' }),
      expect.objectContaining({ mfr_code: 'M5-T10-QUOTE', priced: false, can_buy: false, can_quote: true, image_state: 'live_cdn' }),
      expect.objectContaining({ mfr_code: 'M5-ITEM-COMPAT', can_quote: true }),
      expect.objectContaining({ mfr_code: 'M5-SET-COMPAT', can_quote: true }),
    ]))
    expect(visible.map((r) => r.mfr_code)).toEqual(['M5-ITEM-COMPAT','M5-SET-COMPAT','M5-T10-PRICE','M5-T10-QUOTE'])
    expect((await q(`select product_key, option_count, can_buy, can_quote from dpg_catalog.public_card order by product_key`)).rows.map((r) => r.product_key)).toEqual(['M5-ITEM-COMPAT','M5-SET-COMPAT','M5-T10-PRICE','M5-T10-QUOTE'])
    expect((await q(`select raw_code from dpg_catalog.public_code_lookup order by raw_code`)).rows.map((r) => r.raw_code)).toEqual(['M5-ITEM-COMPAT','M5-SET-COMPAT','M5-T10-PRICE','M5-T10-QUOTE'])
    expect((await q(`select priced,can_buy,can_quote from dpg_catalog.sku_eligibility where sku_id = $1`, [safePrice.skuId])).rows).toEqual([{ priced: true, can_buy: true, can_quote: true }])
    const counts = (await q(`select count(*) filter (where kind='part' and type48 like 'T10.%' and can_list)::int as listed,
      count(*) filter (where kind='part' and type48 like 'T10.%' and can_list and not priced and can_quote and not can_buy)::int as quote_only
      from dpg_catalog.sku_eligibility`)).rows[0]
    expect(counts).toEqual({ listed: 2, quote_only: 1 })
    await withClient(dbUrl(), async (c) => {
      await c.query('begin')
      await c.query('set local role dpg_catalog_ro')
      expect((await c.query('select mfr_code from dpg_catalog.public_option order by mfr_code')).rows).toHaveLength(4)
      await expect(c.query('select count(*) from dpg_catalog.sku_readiness')).rejects.toThrow(/permission denied/)
      await c.query('rollback')
    })
    const t = (await q(`select (select count(*)::int from pg_class c where c.relnamespace = 'dpg_catalog'::regnamespace and c.relkind = 'r') tables,
      (select count(*)::int from pg_class c where c.relnamespace = 'dpg_catalog'::regnamespace and c.relkind = 'r' and c.relrowsecurity) rls,
      (select count(*)::int from pg_proc p where p.pronamespace = 'dpg_catalog'::regnamespace) routines`)).rows[0]
    expect(t).toEqual({ tables: 25, rls: 25, routines: 0 })
    expect((await step('rollback')).result).toBe('rolled-back')
    expect(await signature()).toBe(sigBefore)
    expect((await q(`select mfr_code from dpg_catalog.public_option order by mfr_code`)).rows.map((r) => r.mfr_code)).toEqual(['M5-ITEM-COMPAT','M5-SET-COMPAT'])
    expect((await step('check')).result).toBe('ready')
    expect((await d07EligibilityStep('rollback')).result).toBe('rolled-back')
  }))

})
