import { Client } from 'pg'
import { AsyncLocalStorage } from 'node:async_hooks'
import type { Env } from '../env'

// Existing verified TEST identity chain (login -> runtime role -> three public views).
// Identical proofs to dongphugia-web ca-test-catalogue.ts: refuse to read unless the connection is the
// TEST public read-only login, in a read-only transaction, with no write/CREATE grants anywhere.
const READER = 'dpg_catalog_ro'
// The identity chain per data source. Production: the existing public read login hops (SET only) to dpg_catalog_runtime, then to dpg_catalog_ro
// (Production Catalogue release, plan prod-ca-catalogue). The proofs are identical; only the two role names differ, and the pairing with APP_ENV is fail-closed.
const IDENTITIES = { test: { login: 'dpg_public_m3_test', runtime: 'dpg_catalog_runtime_test' }, production: { login: 'dpg_public_catalogue', runtime: 'dpg_catalog_runtime' } } as const
export type DataSource = keyof typeof IDENTITIES
export function identityFor(env: { DATA_SOURCE?: string; APP_ENV?: string }) {
  const source = env.DATA_SOURCE as DataSource
  if (source !== 'test' && source !== 'production') throw new Error('DATA_SOURCE_INVALID')
  // A test identity can never serve a Production deployment, and the Production identity never a non-Production one.
  if ((source === 'production') !== (env.APP_ENV === 'production')) throw new Error('DATA_SOURCE_ENV_MISMATCH')
  return IDENTITIES[source]
}
export const PUBLIC_VIEWS = ['public_card', 'public_option', 'public_code_lookup']

/** The request's ExecutionContext (set by the worker): connection cleanup runs after the response instead of before it (#696). */
export const requestScope = new AsyncLocalStorage<Partial<Pick<ExecutionContext, 'waitUntil'>>>()
/** Runs `task` after the response when the request has a waitUntil; otherwise (tests, scripts) waits for it. */
export async function afterResponse(task: () => Promise<unknown>): Promise<void> {
  const scope = requestScope.getStore()
  if (typeof scope?.waitUntil === 'function') scope.waitUntil(task().catch(() => undefined))
  else await task().catch(() => undefined)
}
/** Schema features probed once per isolate, inside the identity batch (no extra round trip). */
export const features: { codeMatchesFn?: boolean } = {}
const CODE_FN_PROBE = `SELECT to_regprocedure('dpg_catalog.read_public_code_matches(text)') IS NOT NULL AS ok`

const loginProof = `
  SELECT NOT (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls)
    AND rolcanlogin AND session_user = $1 AND current_user = session_user
    AND current_setting('transaction_read_only') = 'on'
    AND pg_has_role(current_user, $2, 'SET')
    AND NOT pg_has_role(current_user, $2, 'USAGE')
    AND NOT pg_has_role(current_user, 'dpg_catalog_rw', 'MEMBER')
    AND EXISTS (
      SELECT 1 FROM pg_auth_members m
      JOIN pg_roles granted ON granted.oid = m.roleid
      WHERE m.member = (SELECT oid FROM pg_roles WHERE rolname = current_user)
        AND granted.rolname = $2 AND m.set_option AND NOT m.inherit_option AND NOT m.admin_option
    )
    AND NOT EXISTS (
      SELECT 1 FROM pg_auth_members m
      JOIN pg_roles granted ON granted.oid = m.roleid
      WHERE m.member = (SELECT oid FROM pg_roles WHERE rolname = current_user)
        AND granted.rolname LIKE 'dpg_catalog_%' AND granted.rolname <> $2
    )
    AND NOT EXISTS (
      SELECT 1 FROM pg_namespace n WHERE n.nspname IN ('dpg_catalog', 'dpg_app', 'dpg_commerce')
        AND has_schema_privilege(n.oid, 'CREATE')
    )
    AND NOT EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname IN ('dpg_catalog', 'dpg_app', 'dpg_commerce') AND (
        (c.relkind IN ('r','v','m','p','f') AND (
          has_table_privilege(c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
          OR has_any_column_privilege(c.oid, 'INSERT,UPDATE,REFERENCES')
        )) OR (c.relkind = 'S' AND has_sequence_privilege(c.oid, 'USAGE,SELECT,UPDATE'))
      )
    ) AS approved
  FROM pg_roles WHERE rolname = current_user
`

const runtimeRoleProof = `
  SELECT current_user = $1 AND NOT (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls)
    AND NOT rolcanlogin AND pg_has_role(current_user, 'dpg_catalog_ro', 'SET')
    AND NOT pg_has_role(current_user, 'dpg_catalog_ro', 'USAGE')
    AND NOT pg_has_role(current_user, 'dpg_catalog_rw', 'MEMBER')
    AND EXISTS (
      SELECT 1 FROM pg_auth_members m
      JOIN pg_roles granted ON granted.oid = m.roleid
      WHERE m.member = (SELECT oid FROM pg_roles WHERE rolname = current_user)
        AND granted.rolname = $2 AND m.set_option AND NOT m.inherit_option AND NOT m.admin_option
    )
    AND NOT EXISTS (
      SELECT 1 FROM pg_auth_members m
      JOIN pg_roles granted ON granted.oid = m.roleid
      WHERE m.member = (SELECT oid FROM pg_roles WHERE rolname = current_user)
        AND granted.rolname LIKE 'dpg_catalog_%' AND granted.rolname <> $2
    ) AS approved
  FROM pg_roles WHERE rolname = current_user
`

const grantProof = `
  SELECT current_user = $1 AND current_setting('transaction_read_only') = 'on'
    AND NOT EXISTS (
      SELECT 1 FROM pg_namespace n WHERE n.nspname IN ('dpg_catalog', 'dpg_app', 'dpg_commerce')
        AND has_schema_privilege(n.oid, 'CREATE')
    )
    AND NOT EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname IN ('dpg_catalog', 'dpg_app', 'dpg_commerce') AND (
        (c.relkind IN ('r','v','m','p','f') AND (
          has_table_privilege(c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
          OR has_any_column_privilege(c.oid, 'INSERT,UPDATE,REFERENCES')
          OR (has_any_column_privilege(c.oid, 'SELECT')
            AND NOT (n.nspname = 'dpg_catalog' AND c.relkind = 'v' AND c.relname = ANY($2::text[])))
        )) OR (c.relkind = 'S' AND has_sequence_privilege(c.oid, 'USAGE,SELECT,UPDATE'))
      )
    )
    AND NOT EXISTS (
      SELECT 1 FROM unnest($2::text[]) AS allowed(view_name)
      WHERE NOT coalesce(has_table_privilege(to_regclass('dpg_catalog.' || view_name), 'SELECT'), false)
    ) AS approved
`

// Literal binding of the fixed identity constants (never request data) for the single-round-trip batch.
const lit = (v: string) => { if (!/^[a-z_][a-z0-9_]*$/.test(v)) throw new Error('IDENTITY_CONSTANT_INVALID'); return `'${v}'` }
const bind = (sql: string, args: string[]) => sql.replace(/\$(\d)/g, (_, n: string) => args[Number(n) - 1])
export function identityBatch(timeoutS: number, source: DataSource = 'test'): string {
  const { login, runtime } = IDENTITIES[source]
  if (!Number.isInteger(timeoutS) || timeoutS < 1 || timeoutS > 30) throw new Error('TIMEOUT_INVALID')
  const views = `ARRAY[${PUBLIC_VIEWS.map(lit).join(',')}]`
  return [
    'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY',
    `SET LOCAL statement_timeout = '${timeoutS}s'`,
    bind(loginProof, [lit(login), lit(runtime)]),
    `SET LOCAL ROLE ${runtime}`,
    bind(runtimeRoleProof, [lit(runtime), lit(READER)]),
    `SET LOCAL ROLE ${READER}`,
    bind(grantProof, [lit(READER), views]),
  ].join(';\n')
}

/** Public-login read (blog): transaction, timeout and the login proof as one batch; the proof is the third result. */
export function publicLoginBatch(source: DataSource = 'test'): string {
  const { login, runtime } = IDENTITIES[source]
  return ['BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY', "SET LOCAL statement_timeout = '6s'", bind(loginProof, [lit(login), lit(runtime)])].join(';\n')
}

async function sequentialIdentity(client: Client, timeoutS: number, id: { login: string; runtime: string }): Promise<void> {
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
  await client.query(`SET LOCAL statement_timeout = '${timeoutS}s'`)
  const proofs: [string, unknown[], string | null][] = [
    [loginProof, [id.login, id.runtime], id.runtime],
    [runtimeRoleProof, [id.runtime, READER], READER],
    [grantProof, [READER, PUBLIC_VIEWS], null],
  ]
  for (const [sql, args, next] of proofs) {
    const { rows: [r] } = await client.query<{ approved: boolean }>(sql, args)
    if (r?.approved !== true) throw new Error('IDENTITY_REJECTED')
    if (next) await client.query(`SET LOCAL ROLE ${next}`)
  }
}

/**
 * Binds parameters into SQL text as literals (for the single-round-trip batch only). Every value is typed and escaped by the driver's own
 * escapeLiteral; numbers must be finite, arrays become ARRAY[...] (the SQL already carries the ::type cast), objects are never accepted.
 */
export function inlineParams(sql: string, params: unknown[], escape: (v: string) => string): string {
  const lit = (v: unknown): string => {
    if (v === null || v === undefined) return 'NULL'
    if (typeof v === 'number') { if (!Number.isFinite(v)) throw new Error('INLINE_NUMBER_INVALID'); return String(v) }
    if (typeof v === 'boolean') return v ? 'true' : 'false'
    if (typeof v === 'string') return escape(v)
    if (Array.isArray(v)) return `ARRAY[${v.map(lit).join(',')}]`
    throw new Error('INLINE_PARAM_UNSUPPORTED')
  }
  return sql.replace(/\$(\d+)/g, (_, n: string) => { const i = Number(n) - 1; if (!(i in params)) throw new Error('INLINE_PARAM_MISSING'); return lit(params[i]) })
}

export type Q = <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T[]>

/** One read-only, identity-proven transaction per request. Never writes. */
export async function withCatalogue<T>(env: Env, work: (q: Q) => Promise<T>, opts: { timeoutMs?: number } = {}): Promise<T> {
  const identity = identityFor(env)
  const binding = env.PUBLIC_DB
  if (!binding || typeof binding.connectionString !== 'string' || !binding.connectionString) {
    throw new Error('CATALOGUE_BINDING_REQUIRED')
  }
  const timeoutMs = Math.min(opts.timeoutMs ?? 6000, 15000)
  const client = new Client({ connectionString: binding.connectionString, connectionTimeoutMillis: 4000, query_timeout: timeoutMs + 2000 })
  let open = false
  const started = Date.now()
  try {
    await client.connect()
    // ONE round trip (PDP latency, #670): the transaction, its timeout, the three identity proofs and the two role switches are sent as one
    // simple-query batch. The proofs are unchanged; every one must return true before any catalogue query runs (the role switches cannot
    // widen anything: Postgres refuses a SET ROLE the login is not granted, and the transaction is read-only from its first statement).
    open = true // a batch that fails part-way may already have opened the transaction: always roll back
    let batched: { rows: { approved?: boolean }[] }[] | null = null
    // The schema probe rides in the same round trip, after the proofs (a catalogue lookup, not a data read).
    const probe = features.codeMatchesFn === undefined
    try { batched = await client.query(identityBatch(Math.ceil(timeoutMs / 1000), env.DATA_SOURCE as DataSource) + (probe ? ';\n' + CODE_FN_PROBE : '')) as unknown as { rows: { approved?: boolean; ok?: boolean }[] }[] }
    catch (e) {
      // Transport that cannot carry a multi-statement simple query: roll back and run the identical proofs one by one.
      console.log(JSON.stringify({ event: 'IDENTITY_BATCH_FALLBACK', reason: String((e as Error)?.message ?? e).slice(0, 80) }))
      await client.query('ROLLBACK')
      await sequentialIdentity(client, Math.ceil(timeoutMs / 1000), identity)
    }
    if (batched) {
      if (!Array.isArray(batched) || batched.length !== (probe ? 8 : 7)) throw new Error('IDENTITY_REJECTED')
      for (const i of [2, 4, 6]) if (batched[i]?.rows?.[0]?.approved !== true) throw new Error('IDENTITY_REJECTED')
      if (probe) features.codeMatchesFn = (batched[7]?.rows?.[0] as { ok?: boolean } | undefined)?.ok === true
    }
    const timings: string[] = [`proof:${Date.now() - started}`]
    // Queries issued in the same tick (Promise.all) travel as ONE simple-query round trip: the connection is far from the Worker, so each
    // sequential statement costs a full network round trip. Same SQL text, same role and transaction; a single query keeps the extended protocol.
    type Pending = { sql: string; params: unknown[]; resolve: (rows: never) => void; reject: (error: unknown) => void }
    let queue: Pending[] = [], scheduled = false
    const flush = async () => {
      const batch = queue; queue = []; scheduled = false
      const t = Date.now()
      try {
        if (batch.length === 1) { batch[0].resolve((await client.query(batch[0].sql, batch[0].params)).rows as never); return }
        const text = batch.map(b => inlineParams(b.sql, b.params, v => client.escapeLiteral(v))).join(';\n')
        const results = await client.query(text) as unknown as { rows: unknown[] }[]
        if (!Array.isArray(results) || results.length !== batch.length) throw new Error('BATCH_RESULT_MISMATCH')
        batch.forEach((b, i) => b.resolve(results[i].rows as never))
      } catch (error) { for (const b of batch) b.reject(error) } finally { timings.push(`batch${batch.length}:${batch.map(b => b.sql.replace(/\s+/g, ' ').trim().slice(0, 22)).join('+')}:${Date.now() - t}`) }
    }
    const q: Q = (sql, params = []) => new Promise((resolve, reject) => {
      queue.push({ sql, params: params as unknown[], resolve: resolve as never, reject })
      if (!scheduled) { scheduled = true; queueMicrotask(flush) }
    })
    try { return await work(q) } finally { console.log(JSON.stringify({ event: 'CATALOGUE_TIMING', ms: Date.now() - started, timings })) }
  } finally {
    // The read-only transaction is rolled back and the connection closed after the response is sent (one round trip less on every page).
    await afterResponse(async () => {
      try { if (open) await client.query('ROLLBACK') } catch { /* connection already closed */ }
      await client.end().catch(() => undefined)
    })
  }
}

/** Read-only transaction as the TEST public login itself (no catalogue role switch) for non-catalogue public content. */
export async function withPublicLogin<T>(env: Env, work: (q: Q) => Promise<T>): Promise<T> {
  const identity = identityFor(env)
  const client = new Client({ connectionString: env.PUBLIC_DB.connectionString, connectionTimeoutMillis: 4000, query_timeout: 8000 })
  let open = false
  try {
    await client.connect()
    open = true // a batch that fails part-way may already have opened the transaction: always roll back
    // ONE round trip (#696): transaction, timeout and the unchanged login proof travel as one simple-query batch (fixed literals, no request data);
    // the proof must return true before any read. Same sequential fallback as withCatalogue for a transport that cannot carry the batch.
    let approved: boolean | undefined
    try {
      const batch = await client.query(publicLoginBatch(env.DATA_SOURCE as DataSource)) as unknown as { rows: { approved?: boolean }[] }[]
      if (!Array.isArray(batch) || batch.length !== 3) throw new Error('IDENTITY_REJECTED')
      approved = batch[2]?.rows?.[0]?.approved
    } catch (e) {
      if ((e as Error)?.message === 'IDENTITY_REJECTED') throw e
      console.log(JSON.stringify({ event: 'IDENTITY_BATCH_FALLBACK', reason: String((e as Error)?.message ?? e).slice(0, 80) }))
      await client.query('ROLLBACK')
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
      await client.query("SET LOCAL statement_timeout = '6s'")
      approved = (await client.query<{ approved: boolean }>(loginProof, [identity.login, identity.runtime])).rows[0]?.approved
    }
    if (approved !== true) throw new Error('IDENTITY_REJECTED')
    const q: Q = async (sql, params = []) => (await client.query(sql, params as unknown[])).rows as never
    return await work(q)
  } finally {
    await afterResponse(async () => {
      try { if (open) await client.query('ROLLBACK') } catch { /* closed */ }
      await client.end().catch(() => undefined)
    })
  }
}
