import { Client } from 'pg'
import type { Env } from '../env'

// Existing verified TEST identity chain (login -> runtime role -> three public views).
// Identical proofs to dongphugia-web ca-test-catalogue.ts: refuse to read unless the connection is the
// TEST public read-only login, in a read-only transaction, with no write/CREATE grants anywhere.
const READER = 'dpg_catalog_ro'
const LOGIN = 'dpg_public_m3_test'
const RUNTIME_ROLE = 'dpg_catalog_runtime_test'
export const PUBLIC_VIEWS = ['public_card', 'public_option', 'public_code_lookup']

const loginProof = `
  SELECT NOT (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls)
    AND rolcanlogin AND session_user = $1 AND current_user = session_user
    AND current_setting('transaction_read_only') = 'on'
    AND pg_has_role(current_user, 'dpg_catalog_runtime_test', 'SET')
    AND NOT pg_has_role(current_user, 'dpg_catalog_runtime_test', 'USAGE')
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

export type Q = <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T[]>

/** One read-only, identity-proven transaction per request. Never writes. */
export async function withCatalogue<T>(env: Env, work: (q: Q) => Promise<T>, opts: { timeoutMs?: number } = {}): Promise<T> {
  if (env.DATA_SOURCE !== 'test') throw new Error('DATA_SOURCE_NOT_TEST')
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
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
    open = true
    await client.query(`SET LOCAL statement_timeout = '${Math.ceil(timeoutMs / 1000)}s'`)
    const proof = async (sql: string, params: unknown[]) => {
      const { rows: [r] } = await client.query<{ approved: boolean }>(sql, params)
      if (r?.approved !== true) throw new Error('IDENTITY_REJECTED')
    }
    await proof(loginProof, [LOGIN, RUNTIME_ROLE])
    await client.query(`SET LOCAL ROLE ${RUNTIME_ROLE}`)
    await proof(runtimeRoleProof, [RUNTIME_ROLE, READER])
    await client.query(`SET LOCAL ROLE ${READER}`)
    await proof(grantProof, [READER, PUBLIC_VIEWS])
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

/** Read-only transaction as the TEST public login itself (no catalogue role switch) for non-catalogue public content. */
export async function withPublicLogin<T>(env: Env, work: (q: Q) => Promise<T>): Promise<T> {
  if (env.DATA_SOURCE !== 'test') throw new Error('DATA_SOURCE_NOT_TEST')
  const client = new Client({ connectionString: env.PUBLIC_DB.connectionString, connectionTimeoutMillis: 4000, query_timeout: 8000 })
  let open = false
  try {
    await client.connect()
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
    open = true
    await client.query("SET LOCAL statement_timeout = '6s'")
    const { rows: [r] } = await client.query<{ approved: boolean }>(loginProof, [LOGIN, RUNTIME_ROLE])
    if (r?.approved !== true) throw new Error('IDENTITY_REJECTED')
    const q: Q = async (sql, params = []) => (await client.query(sql, params as unknown[])).rows as never
    return await work(q)
  } finally {
    try { if (open) await client.query('ROLLBACK') } catch { /* closed */ }
    await client.end().catch(() => undefined)
  }
}
