// Shared helpers for the Production Catalogue release package (#670, prod-ca-catalogue). Pure functions: no network, no database.
import { createHash } from 'node:crypto'

export const md5 = (s) => createHash('md5').update(s).digest('hex')
export const sha256 = (s) => createHash('sha256').update(s).digest('hex')

export const PLAN_ID = 'prod-ca-catalogue'
// Production role names. TEST used `dpg_catalog_runtime_test` for the same SET-only hop; Production gets the neutral name.
export const ROLE_MAP = Object.freeze({ dpg_catalog_runtime_test: 'dpg_catalog_runtime' })
export const PRODUCTION_PUBLIC_LOGIN = 'dpg_public_catalogue' // existing Hyperdrive read-only login of the live Worker (verified read-only, no new credential)

const PRIV = { a: 'INSERT', r: 'SELECT', w: 'UPDATE', d: 'DELETE', D: 'TRUNCATE', x: 'REFERENCES', t: 'TRIGGER', m: 'MAINTAIN', U: 'USAGE', C: 'CREATE', X: 'EXECUTE' }
export const q = (s) => `"${String(s).replaceAll('"', '""')}"` // identifier
export const lit = (s) => `'${String(s).replaceAll("'", "''")}'` // string literal (standard_conforming_strings on)

/** Parse a Postgres ACL text `{grantee=privs/grantor,...}` into [{grantee, privs[]}]; empty grantee is PUBLIC. */
export function parseAcl(text) {
  if (!text) return []
  const inner = text.replace(/^\{/, '').replace(/\}$/, '')
  if (!inner) return []
  return inner.split(',').map((entry) => {
    const m = /^"?([^="]*)"?=([a-zA-Z*]*)\/"?([^"]*)"?$/.exec(entry)
    if (!m) throw new Error(`ACL_UNPARSEABLE:${entry}`)
    const privs = [...m[2].replaceAll('*', '')].map((c) => { if (!PRIV[c]) throw new Error(`ACL_PRIV_UNKNOWN:${c}`); return PRIV[c] })
    if (m[2].includes('*')) throw new Error(`ACL_GRANT_OPTION_UNSUPPORTED:${entry}`)
    return { grantee: m[1] || 'PUBLIC', grantor: m[3], privs }
  })
}

const mapRole = (r) => ROLE_MAP[r] ?? r
/** GRANT statements for every non-owner grantee of a table-like object or sequence. */
export function grantsSql(kind, qualified, acl, owner = 'postgres') {
  const out = []
  for (const e of parseAcl(acl)) {
    if (e.grantee === owner) continue
    const g = e.grantee === 'PUBLIC' ? 'PUBLIC' : q(mapRole(e.grantee))
    out.push(`GRANT ${e.privs.join(', ')} ON ${kind} ${qualified} TO ${g};`)
  }
  return out
}

/** Stable JSON text for hashing manifests. */
export function canonicalJson(v) {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(v[k])}`).join(',')}}`
  return JSON.stringify(v)
}

/** Topological order of views by their in-schema dependencies (deterministic). */
export function orderViews(views) {
  const byName = new Map(views.map((v) => [v.name, v]))
  const done = new Set()
  const out = []
  const visit = (name, stack = []) => {
    if (done.has(name)) return
    if (stack.includes(name)) throw new Error(`VIEW_CYCLE:${[...stack, name].join('>')}`)
    const v = byName.get(name)
    if (!v) return // a table dependency
    for (const d of [...v.deps].sort()) visit(d, [...stack, name])
    done.add(name)
    out.push(v)
  }
  for (const v of [...views].sort((a, b) => a.name.localeCompare(b.name))) visit(v.name)
  return out
}
