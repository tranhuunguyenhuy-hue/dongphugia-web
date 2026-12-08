// Production DDL for the Catalogue namespace, generated from a read-only introspection of the pinned TEST project
// (release/prod-ca/sql/introspect-catalog.sql). Pure: document in, SQL text out. Deterministic.
import { ROLE_MAP, PRODUCTION_PUBLIC_LOGIN, grantsSql, orderViews, q } from './lib.mjs'

const S = 'dpg_catalog'
const NOLOGIN = 'NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS'
const mapRole = (r) => ROLE_MAP[r] ?? r
const big = (n) => (Number(n) >= 9.2e18 ? '9223372036854775807' : Number(n) <= -9.2e18 ? '-9223372036854775808' : String(n))
const colSql = (c) => {
  if (c.identity || c.generated) throw new Error(`COLUMN_FEATURE_UNSUPPORTED:${c.name}`)
  return `  ${q(c.name)} ${c.type}${c.collation ? ` COLLATE ${q(c.collation)}` : ''}${c.default != null ? ` DEFAULT ${c.default}` : ''}${c.notnull ? ' NOT NULL' : ''}`
}

export function rolesAndSchemaSql(doc) {
  const roles = doc.roles.map((r) => ({ ...r, name: mapRole(r.name) }))
  const out = ['-- Production Catalogue namespace: roles and schema. Additive only; no existing object is changed.']
  for (const r of roles) {
    if (r.login || r.super || r.createdb || r.createrole || r.replication || r.bypassrls || r.inherit) throw new Error(`ROLE_NOT_LEAST_PRIVILEGE:${r.name}`)
    out.push(`CREATE ROLE ${q(r.name)} ${NOLOGIN};`)
    for (const cfg of r.config ?? []) { const [k, v] = cfg.split('='); out.push(`ALTER ROLE ${q(r.name)} SET ${k} = ${/^[a-z0-9_]+$/i.test(v) ? `'${v}'` : v};`) }
  }
  out.push(`CREATE SCHEMA ${S} AUTHORIZATION ${doc.schema.owner};`)
  for (const e of doc.schema.acl.replace(/^\{|\}$/g, '').split(',')) {
    const m = /^([^=]*)=([A-Z]+)\/(.*)$/.exec(e)
    if (!m || m[1] === doc.schema.owner) continue
    out.push(`GRANT ${m[2] === 'U' ? 'USAGE' : m[2] === 'C' ? 'CREATE' : 'USAGE, CREATE'} ON SCHEMA ${S} TO ${q(mapRole(m[1]))};`)
  }
  // The TEST chain: login -> SET-only runtime role -> read-only reader. Production: the existing read-only Hyperdrive login gets only the final SET-only hop in a separate step.
  out.push(`GRANT dpg_catalog_ro TO dpg_catalog_runtime WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;`)
  return out.join('\n') + '\n'
}

export function tablesSql(doc) {
  const out = ['-- Sequences, tables, primary/unique/check constraints, row level security and grants. Foreign keys and secondary indexes follow the data load.']
  for (const s of doc.sequences) {
    out.push(`CREATE SEQUENCE ${S}.${q(s.name)} AS ${s.type} START WITH ${s.start} INCREMENT BY ${s.incr} MINVALUE ${big(s.min)} MAXVALUE ${big(s.max)} CACHE ${s.cache} NO CYCLE;`)
  }
  for (const t of doc.tables) {
    out.push(`CREATE TABLE ${S}.${q(t.name)} (\n${t.columns.map(colSql).join(',\n')}\n);`)
  }
  for (const s of doc.sequences) if (s.owned_by) out.push(`ALTER SEQUENCE ${S}.${q(s.name)} OWNED BY ${s.owned_by};`)
  for (const t of doc.tables) {
    for (const k of t.constraints.filter((c) => c.type !== 'f')) out.push(`ALTER TABLE ${S}.${q(t.name)} ADD CONSTRAINT ${q(k.name)} ${k.def};`)
    if (t.rls) out.push(`ALTER TABLE ${S}.${q(t.name)} ENABLE ROW LEVEL SECURITY;`)
    if (t.force_rls) out.push(`ALTER TABLE ${S}.${q(t.name)} FORCE ROW LEVEL SECURITY;`)
    for (const p of t.policies) {
      out.push(`CREATE POLICY ${q(p.name)} ON ${S}.${q(t.name)} AS ${p.permissive} FOR ${p.cmd} TO ${p.roles.map((r) => q(mapRole(r))).join(', ')} USING (${p.qual}) WITH CHECK (${p.check});`)
    }
    out.push(...grantsSql('TABLE', `${S}.${q(t.name)}`, t.acl, t.owner))
  }
  for (const s of doc.sequences) out.push(...grantsSql('SEQUENCE', `${S}.${q(s.name)}`, s.acl))
  return out.join('\n') + '\n'
}

/** Secondary indexes and foreign keys: created after the data load (fast, and forward references between chunks cannot fail). */
export function postLoadSql(doc) {
  const out = ['-- Secondary indexes, then foreign keys (validated against the loaded data).']
  for (const t of doc.tables) for (const i of t.indexes) out.push(`${i.def};`)
  for (const t of doc.tables) for (const k of t.constraints.filter((c) => c.type === 'f')) out.push(`ALTER TABLE ${S}.${q(t.name)} ADD CONSTRAINT ${q(k.name)} ${k.def};`)
  return out.join('\n') + '\n'
}

const viewSql = (v) => {
  const opts = (v.options ?? []).length ? ` WITH (${v.options.join(', ')})` : ''
  return `CREATE VIEW ${S}.${q(v.name)}${opts} AS\n${v.def.trim().replace(/;$/, '')};`
}
const fnId = (f) => `${S}.${q(f.name)}(${f.args})`

/** Functions that a view calls must exist first; every other function follows the views. */
export function viewsAndFunctionsSql(doc) {
  const viewText = doc.views.map((v) => v.def).join('\n')
  const early = doc.functions.filter((f) => new RegExp(`\\b${f.name}\\s*\\(`).test(viewText))
  const late = doc.functions.filter((f) => !early.includes(f))
  const fn = (f) => {
    const out = [`${f.def.trim().replace(/;$/, '')};`, `REVOKE ALL ON FUNCTION ${fnId(f)} FROM PUBLIC;`]
    out.push(...grantsSql('FUNCTION', fnId(f), f.acl, f.owner))
    return out
  }
  const out = ['-- Read functions and views (public contract). Views are created in dependency order.']
  for (const f of early) out.push(...fn(f))
  for (const v of orderViews(doc.views)) { out.push(viewSql(v)); out.push(...grantsSql('TABLE', `${S}.${q(v.name)}`, v.acl, v.owner)) }
  for (const f of late) out.push(...fn(f))
  return out.join('\n') + '\n'
}

export const runtimeGrantSql = () => `-- Existing read-only Hyperdrive login -> SET-only runtime hop (cannot inherit any Catalogue privilege; TEST proof chain).
GRANT dpg_catalog_runtime TO ${q(PRODUCTION_PUBLIC_LOGIN)} WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
`
export const runtimeRevokeSql = () => `REVOKE dpg_catalog_runtime FROM ${q(PRODUCTION_PUBLIC_LOGIN)};
`
