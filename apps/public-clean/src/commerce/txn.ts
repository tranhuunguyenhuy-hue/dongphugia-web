// The ONLY write path of #703: an EXECUTE-only, identity-proven call into dpg_txn.* (new isolated Commerce data contract, release plan test-commerce-foundation).
// Separate binding (COMMERCE_DB: a Hyperdrive of the SAME environment used as transport only; no legacy schema, function or API is used), never PUBLIC_DB. The login can only SET ROLE dpg_txn_intake; that role holds EXECUTE on four functions and nothing else.
import { Client } from 'pg'
import type { Env } from '../env'
import { afterResponse } from '../data/db'

// Transport only: the existing authenticated login of the environment (PM disposition on #703 / #717). Its legacy memberships are revoked by the reviewed release plan; the proof below accepts it ONLY
// when its single membership is SET-only on dpg_txn_intake, so a login that still holds the old order-intake privileges is rejected (fail closed). Production stays closed until the reviewed flag `commerce_v2` is on.
const LOGINS = { test: 'dpg_order_intake_login', production: 'dpg_order_intake_login' } as const   // the SAME role name in two different databases: the binding (Hyperdrive) is per environment, the environment marker below proves it
const ROLE = 'dpg_txn_intake'

const loginProof = (login: string) => `
  SELECT session_user = '${login}' AND current_user = session_user
    AND NOT (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls) AND rolcanlogin
    AND pg_has_role(current_user, '${ROLE}', 'SET') AND NOT pg_has_role(current_user, '${ROLE}', 'USAGE')
    AND NOT EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = (SELECT oid FROM pg_roles WHERE rolname = current_user)
      AND (m.roleid <> (SELECT oid FROM pg_roles WHERE rolname = '${ROLE}') OR NOT m.set_option OR m.inherit_option OR m.admin_option))
    AS approved FROM pg_roles WHERE rolname = current_user`
// Same proof, schema filter FIRST: the privilege functions run only on the relations of the four schemas (about 12 ms on TEST) instead of on every relation of the database (about 250 ms per request).
const roleProof = `
  SELECT current_user = '${ROLE}' AND NOT EXISTS (
      SELECT 1 FROM pg_class c
      WHERE c.relnamespace = ANY (ARRAY(SELECT oid FROM pg_namespace WHERE nspname IN ('dpg_txn', 'dpg_catalog', 'dpg_app', 'dpg_commerce'))) AND c.relkind IN ('r','v','m','p','f')
        AND (has_any_column_privilege(c.oid, 'SELECT,INSERT,UPDATE,REFERENCES') OR has_table_privilege(c.oid, 'DELETE,TRUNCATE,TRIGGER')))
    AND NOT EXISTS (SELECT 1 FROM pg_namespace n WHERE n.nspname IN ('dpg_txn', 'dpg_catalog', 'dpg_app', 'dpg_commerce') AND has_schema_privilege(n.oid, 'CREATE'))
    AND NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'dpg_txn' AND p.proname LIKE 'admin\\_%' AND has_function_privilege(p.oid, 'EXECUTE'))
    AS approved`
/** The database states which environment it is (dpg_txn.environment(), readable by the customer role only): a Production Worker bound to a TEST database (or the reverse) fails closed BEFORE any function runs. */
const envProof = (target: string) => `SELECT dpg_txn.environment() = '${target}' AS approved`

export type TxnResult = { ok: true; [k: string]: unknown } | { ok: false; code: string; details?: Record<string, unknown> }
export type Call =
  | { fn: 'session_bootstrap'; token: Uint8Array }
  | { fn: 'rfq_submit'; token: Uint8Array; key: string; ipHash: string; input: unknown }
  | { fn: 'submissions_list'; token: Uint8Array }
  | { fn: 'rfq_read'; token: Uint8Array; code: string }
  | { fn: 'order_submit'; token: Uint8Array; key: string; ipHash: string; input: unknown }
  | { fn: 'order_read'; token: Uint8Array; code: string }
  | { fn: 'quote_decide'; token: Uint8Array; key: string; code: string; version: number; accept: boolean }
  | { fn: 'order_for_rfq'; token: Uint8Array; code: string }
  | { fn: 'rfq_adjust'; token: Uint8Array; key: string; ipHash: string; code: string; message: string }
  | { fn: 'order_change_request'; token: Uint8Array; key: string; ipHash: string; code: string; kind: string; message: string }
  | { fn: 'order_change_decision'; token: Uint8Array; key: string; code: string; ref: string; decision: string; digest: string | null }

const hexBytea = (b: Uint8Array) => `'\\x${[...b].map(x => x.toString(16).padStart(2, '0')).join('')}'::bytea`

/** The ONLY environments this path can run in, as exact pairs (never a prefix, never inferred): TEST Staging (`APP_ENV=staging` + `DATA_SOURCE=test`) and Production (`APP_ENV=production` + `DATA_SOURCE=production`).
 *  Anything else, a flag that is not exactly 'on', or a mismatched pair is closed and answers like an unknown route. Production is additionally gated by the reviewed flag `commerce_v2` (binding + var written by the protected release lane). */
export const commerceTarget = (env: Env): 'test' | 'production' | null =>
  env.COMMERCE_V2 !== 'on' ? null
    : env.APP_ENV === 'production' ? (env.DATA_SOURCE === 'production' ? 'production' : null)
    : env.APP_ENV === 'staging' && env.DATA_SOURCE === 'test' ? 'test' : null
export const commerceReady = (env: Env) => commerceTarget(env) !== null

/** One transaction: batch(BEGIN, timeout, login proof, SET ROLE, role proof) -> one call + COMMIT. Both proofs must be true before the function runs. */
export async function callTxn(env: Env, call: Call): Promise<TxnResult> {
  const target = commerceTarget(env)
  if (!target) throw new Error('COMMERCE_NOT_READY')
  const binding = env.COMMERCE_DB
  if (!binding || typeof binding.connectionString !== 'string' || !binding.connectionString) return { ok: false, code: 'UNAVAILABLE' }
  const client = new Client({ connectionString: binding.connectionString, connectionTimeoutMillis: 4000, query_timeout: 10000 })
  let open = false
  try {
    await client.connect()
    open = true
    const proof = await client.query(['BEGIN', "SET LOCAL statement_timeout = '8s'", loginProof(LOGINS[target]), `SET LOCAL ROLE ${ROLE}`, roleProof, envProof(target)].join(';\n')) as unknown as { rows: { approved?: boolean }[] }[]
    if (!Array.isArray(proof) || proof.length !== 6 || proof[2]?.rows?.[0]?.approved !== true || proof[4]?.rows?.[0]?.approved !== true || proof[5]?.rows?.[0]?.approved !== true) throw new Error('COMMERCE_IDENTITY_REJECTED')
    const s = (v: string) => client.escapeLiteral(v)
    const sql = call.fn === 'session_bootstrap' ? `SELECT dpg_txn.session_bootstrap(${hexBytea(call.token)}) AS r`
      : call.fn === 'submissions_list' ? `SELECT dpg_txn.submissions_list(${hexBytea(call.token)}) AS r`
      : call.fn === 'rfq_read' ? `SELECT dpg_txn.rfq_read(${hexBytea(call.token)}, ${s(call.code)}) AS r`
      : call.fn === 'order_read' ? `SELECT dpg_txn.order_read(${hexBytea(call.token)}, ${s(call.code)}) AS r`
      : call.fn === 'order_for_rfq' ? `SELECT dpg_txn.order_for_rfq(${hexBytea(call.token)}, ${s(call.code)}) AS r`
      : call.fn === 'quote_decide' ? `SELECT dpg_txn.quote_decide(${hexBytea(call.token)}, ${s(call.key)}, ${s(call.code)}, ${Math.trunc(call.version)}, ${call.accept ? 'true' : 'false'}) AS r`
      : call.fn === 'rfq_adjust' ? `SELECT dpg_txn.rfq_adjust(${hexBytea(call.token)}, ${s(call.key)}, ${s(call.ipHash)}, ${s(call.code)}, ${s(call.message)}) AS r`
      : call.fn === 'order_change_request' ? `SELECT dpg_txn.order_change_request(${hexBytea(call.token)}, ${s(call.key)}, ${s(call.ipHash)}, ${s(call.code)}, ${s(call.kind)}, ${s(call.message)}) AS r`
      : call.fn === 'order_change_decision' ? `SELECT dpg_txn.order_change_decision(${hexBytea(call.token)}, ${s(call.key)}, ${s(call.code)}, ${s(call.ref)}, ${s(call.decision)}, ${call.digest === null ? 'NULL' : s(call.digest)}) AS r`
      : call.fn === 'order_submit' ? `SELECT dpg_txn.order_submit(${hexBytea(call.token)}, ${s(call.key)}, ${s(call.ipHash)}, ${s(JSON.stringify(call.input))}::jsonb) AS r`
      : `SELECT dpg_txn.rfq_submit(${hexBytea(call.token)}, ${s(call.key)}, ${s(call.ipHash)}, ${s(JSON.stringify(call.input))}::jsonb) AS r`
    // The function and COMMIT travel together: a refusal also commits (rate counters persist), and nothing is reported before the commit.
    const out = await client.query(`${sql};\nCOMMIT`) as unknown as { rows: { r: TxnResult }[] }[]
    open = false
    const r = out?.[0]?.rows?.[0]?.r
    if (!r || typeof r !== 'object' || typeof (r as { ok?: unknown }).ok !== 'boolean') throw new Error('COMMERCE_RESULT_INVALID')
    return r
  } finally {
    await afterResponse(async () => {
      try { if (open) await client.query('ROLLBACK') } catch { /* closed */ }
      await client.end().catch(() => undefined)
    })
  }
}
