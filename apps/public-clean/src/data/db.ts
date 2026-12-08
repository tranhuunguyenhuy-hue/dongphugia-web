import { Client } from 'pg'
import type { Env } from '../env'

// Existing verified TEST identity chain (login -> runtime role -> three public views).
// Identical proofs to dongphugia-web ca-test-catalogue.ts: refuse to read unless the connection is the
// TEST public read-only login, in a read-only transaction, with no write/CREATE grants anywhere.
const READER = 'dpg_catalog_ro'
// Identity profile per DATA_SOURCE. 'test' is the verified TEST chain. 'production' is the chain created by the reviewed release plan
// prod-ca-catalogue: the EXISTING Hyperdrive login dpg_public_catalogue, SET-only (never inheriting) into the NOLOGIN dpg_catalog_runtime,
// which is SET-only into dpg_catalog_ro (three public views). Same proofs; any other DATA_SOURCE fails closed.
export interface Identity { login: string; runtime: string }
const IDENTITIES: Record<string, Identity> = {
  test: { login: 'dpg_public_m3_test', runtime: 'dpg_catalog_runtime_test' },
  production: { login: 'dpg_public_catalogue', runtime: 'dpg_catalog_runtime' },
}
export function identityFor(source: string | undefined): Identity {
  const id = source ? IDENTITIES[source] : undefined
  if (!id || !Object.prototype.hasOwnProperty.call(IDENTITIES, source as string)) throw new Error('DATA_SOURCE_NOT_SUPPORTED')
  return id
}
export const PUBLIC_VIEWS = ['public_card', 'public_option', 'public_code_lookup']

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
export function identityBatch(timeoutS: number, id: Identity = IDENTITIES.test): string {
  if (!Number.isInteger(timeoutS) || timeoutS < 1 || timeoutS > 30) throw new Error('TIMEOUT_INVALID')
  const views = `ARRAY[${PUBLIC_VIEWS.map(lit).join(',')}]`
  return [
    'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY',
    `SET LOCAL statement_timeout = '${timeoutS}s'`,
    bind(loginProof, [lit(id.login), lit(id.runtime)]),
    `SET LOCAL ROLE ${lit(id.runtime).slice(1, -1)}`,
    bind(runtimeRoleProof, [lit(id.runtime), lit(READER)]),
    `SET LOCAL ROLE ${READER}`,
    bind(grantProof, [lit(READER), views]),
  ].join(';\n')
}

async function sequentialIdentity(client: Client, timeoutS: number, id: Identity): Promise<void> {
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

export type Q = <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T[]>

/** One read-only, identity-proven transaction per request. Never writes. */
export async function withCatalogue<T>(env: Env, work: (q: Q) => Promise<T>, opts: { timeoutMs?: number } = {}): Promise<T> {
  const id = identityFor(env.DATA_SOURCE)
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
    try { batched = await client.query(identityBatch(Math.ceil(timeoutMs / 1000), id)) as unknown as { rows: { approved?: boolean }[] }[] }
    catch (e) {
      // Transport that cannot carry a multi-statement simple query: roll back and run the identical proofs one by one.
      console.log(JSON.stringify({ event: 'IDENTITY_BATCH_FALLBACK', reason: String((e as Error)?.message ?? e).slice(0, 80) }))
      await client.query('ROLLBACK')
      await sequentialIdentity(client, Math.ceil(timeoutMs / 1000), id)
    }
    if (batched) {
      if (!Array.isArray(batched) || batched.length !== 7) throw new Error('IDENTITY_REJECTED')
      for (const i of [2, 4, 6]) if (batched[i]?.rows?.[0]?.approved !== true) throw new Error('IDENTITY_REJECTED')
    }
    const timings: string[] = [`proof:${Date.now() - started}`]
    const q: Q = async (sql, params = []) => {
      const t = Date.now()
      try { return (await client.query(sql, params as unknown[])).rows as never } finally { timings.push(`${sql.replace(/\s+/g, ' ').trim().slice(0, 40)}:${Date.now() - t}`) }
    }
    try { return await work(q) } finally { console.log(JSON.stringify({ event: 'CATALOGUE_TIMING', ms: Date.now() - started, timings })) }
  } finally {
    try { if (open) await client.query('ROLLBACK') } catch { /* connection already closed */ }
    await client.end().catch(() => undefined)
  }
}

/** Read-only transaction as the public login itself (no catalogue role switch) for non-catalogue public content. */
export async function withPublicLogin<T>(env: Env, work: (q: Q) => Promise<T>): Promise<T> {
  const id = identityFor(env.DATA_SOURCE)
  const client = new Client({ connectionString: env.PUBLIC_DB.connectionString, connectionTimeoutMillis: 4000, query_timeout: 8000 })
  let open = false
  try {
    await client.connect()
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
    open = true
    await client.query("SET LOCAL statement_timeout = '6s'")
    const { rows: [r] } = await client.query<{ approved: boolean }>(loginProof, [id.login, id.runtime])
    if (r?.approved !== true) throw new Error('IDENTITY_REJECTED')
    const q: Q = async (sql, params = []) => (await client.query(sql, params as unknown[])).rows as never
    return await work(q)
  } finally {
    try { if (open) await client.query('ROLLBACK') } catch { /* closed */ }
    await client.end().catch(() => undefined)
  }
}
