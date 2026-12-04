// Project CA (#618): the catalogue DDL has ONE source, the reviewed release plan release/plans/test-ca-m1-catalogue.
// Local/CI tests load exactly the DDL slice of each apply step (the text between the M1-DDL markers); they never carry a copy.
// Local/CI only: refuses non-loopback databases (never run against a hosted project).
import { readFileSync } from 'node:fs'

export const PLAN_ID = 'test-ca-m1-catalogue'
const PLAN_DIR = new URL(`../../../release/plans/${PLAN_ID}/`, import.meta.url)
const STEPS = ['001-create-catalogue.sql', '002-create-contracts.sql']

/** DDL slices (between the M1-DDL markers) of the given apply files of a plan; default = the catalogue plan. */
export function ddlSlices(planId = PLAN_ID, files = STEPS) {
  const dir = new URL(`../../../release/plans/${planId}/`, import.meta.url)
  return files.map((f) => {
    const text = readFileSync(new URL(f, dir), 'utf8')
    const a = text.indexOf('-- M1-DDL-BEGIN')
    const b = text.indexOf('-- M1-DDL-END')
    if (a < 0 || b < a) throw new Error(`M1-DDL markers missing in ${f}`)
    return text.slice(a, b)
  })
}

export function planSql(planId, file) {
  const dir = new URL(`../../../release/plans/${planId}/`, import.meta.url)
  return readFileSync(new URL(file, dir), 'utf8')
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

/**
 * Rebuild dpg_catalog from the plan DDL on a local throwaway database. The slice's two NOLOGIN roles are not created here
 * (cluster-wide roles would disturb the plan test's baseline fingerprints): their names become PUBLIC in policies and grants.
 */
export async function loadPlanSchema(c) {
  // the CLIENT's target decides (the CI database service runs in a container, so the server's own address is not loopback)
  const host = c.connectionParameters?.host ?? c.host ?? ''
  if (!LOOPBACK.has(host) && !String(host).startsWith('/')) throw new Error(`REFUSED_NON_LOCAL_DATABASE:${host}`)
  await c.query('drop schema if exists dpg_catalog cascade')
  const sql = ddlSlices().join('\n')
    .replace(/^create role dpg_catalog_(rw|ro) [^;]*;\n/gm, '')
    .replaceAll('dpg_catalog_rw', 'public').replaceAll('dpg_catalog_ro', 'public')
  await c.query(sql)
}

export const FOUNDATION_PLAN_ID = 'test-ca-m2-foundation'
const FOUNDATION_STEPS = ['001-create-tables.sql', '002-create-views.sql']
export const COMMERCIAL_PLAN_ID = 'test-ca-m2-commercial'
export const PUBLIC_READ_PLAN_ID = 'test-ca-m2-public-read'
export const D07_READINESS_PLAN_ID = 'test-ca-m2-d07-readiness'
export const D07_ELIGIBILITY_PLAN_ID = 'test-ca-m2-d07-eligibility'
export const T10_PART_ELIGIBILITY_PLAN_ID = 'test-ca-m5-t10-part-eligibility'

/** Same as loadPlanSchema plus the M2.1 foundation plan (tables, media metadata columns, views), for the patch engine and the M2 data tests. */
export async function loadFoundationSchema(c) {
  await loadPlanSchema(c)
  const sql = ddlSlices(FOUNDATION_PLAN_ID, FOUNDATION_STEPS).join('\n')
    .replaceAll('dpg_catalog_rw', 'public').replaceAll('dpg_catalog_ro', 'public')
  await c.query(sql)
}

/** Same as loadFoundationSchema plus the M2 D01 commercial history (price_version), for the commercial reconciliation tests. */
export async function loadCommercialSchema(c) {
  await loadFoundationSchema(c)
  const sql = ddlSlices(COMMERCIAL_PLAN_ID, ['001-commercial-history.sql']).join('\n')
    .replaceAll('dpg_catalog_rw', 'public').replaceAll('dpg_catalog_ro', 'public')
  await c.query(sql)
}

/** Same as loadCommercialSchema plus the M2 public read contract (verified Bunny delivery URL, image state, unique exact SKU key), for the read-contract and ingest tests. */
export async function loadPublicReadSchema(c) {
  await loadCommercialSchema(c)
  const sql = ddlSlices(PUBLIC_READ_PLAN_ID, ['001-public-read-and-identity.sql']).join('\n')
    .replaceAll('dpg_catalog_rw', 'public').replaceAll('dpg_catalog_ro', 'public')
  await c.query(sql)
}

/** Same as loadPublicReadSchema plus the D07 readiness correction: the base TEST contract for ingest and engine tests. */
export async function loadReadinessSchema(c) {
  await loadPublicReadSchema(c)
  const sql = ddlSlices(D07_READINESS_PLAN_ID, ['001-d07-readiness.sql']).join('\n')
    .replaceAll('dpg_catalog_rw', 'public').replaceAll('dpg_catalog_ro', 'public')
  await c.query(sql)
}

/** Apply the D07 and T10 view contracts only for the focused T10 integration fixture. */
export async function loadT10PartEligibilitySchema(c) {
  for (const [planId, file] of [
    [D07_READINESS_PLAN_ID, '001-d07-readiness.sql'],
    [D07_ELIGIBILITY_PLAN_ID, '001-d07-eligibility.sql'],
    [T10_PART_ELIGIBILITY_PLAN_ID, '001-t10-part-eligibility.sql'],
  ]) {
    const sql = ddlSlices(planId, [file]).join('\n')
      .replaceAll('dpg_catalog_rw', 'public').replaceAll('dpg_catalog_ro', 'public')
    await c.query(sql)
  }
}

/** Restore the two baseline D07 views without dropping integration-test rows. */
export async function restoreReadinessSchemaViews(c) {
  const eligibility = planSql(D07_ELIGIBILITY_PLAN_ID, '001-d07-eligibility.rollback.sql')
    .replaceAll('dpg_catalog_rw', 'public').replaceAll('dpg_catalog_ro', 'public')
  const readiness = ddlSlices(D07_READINESS_PLAN_ID, ['001-d07-readiness.sql']).join('\n')
    .replaceAll('dpg_catalog_rw', 'public').replaceAll('dpg_catalog_ro', 'public')
  await c.query(eligibility)
  await c.query(readiness)
}

export async function dropPlanSchema(c) {
  await c.query('drop schema if exists dpg_catalog cascade')
}
