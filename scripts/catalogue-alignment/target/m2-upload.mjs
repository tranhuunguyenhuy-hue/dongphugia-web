// Project CA (#618) M2.6: the Owner-mediated private route for patch packages. Private data (Codex content and attribute proposals, media metadata, a larger legacy
// export) is never committed: the Owner uploads ONE gzip through the authenticated Admin page (same chunk store as the M1 bundle), the request pins its sha256, and this
// operation stages every patch of the package. Staging changes nothing in the catalogue; each patch is then applied (or rejected with its reasons) by `m2-apply-patch`.
//
// package JSON: { "schema": "dpg-ca-patches/1", "patches": [ { "kind", "producer": "claude|codex", "version", "label", "rows": [ { "key": {...}, "payload": {...} } ] } ] }
import { KINDS, stagePatch } from './patch-engine.mjs'
import { inflateJson, readStagedGzip } from './staged-upload.mjs'

export const PATCH_PACKAGE_SCHEMA = 'dpg-ca-patches/1'
export const CLAUDE_ONLY_KINDS = Object.freeze(['voucher'])
const MAX_PATCHES = 30
const MAX_ROWS_TOTAL = 150000
const fail = (code, detail = '') => { throw new Error(detail ? `${code}:${detail}` : code) }
const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

/** Pure: structural check of the decoded package (a rejected package stages nothing). */
export function assertPackageShape(pkg) {
  if (!isPlain(pkg) || pkg.schema !== PATCH_PACKAGE_SCHEMA) fail('PACKAGE_SCHEMA_INVALID')
  if (!Array.isArray(pkg.patches) || !pkg.patches.length || pkg.patches.length > MAX_PATCHES) fail('PACKAGE_PATCHES_INVALID')
  let rows = 0
  pkg.patches.forEach((p, i) => {
    if (!isPlain(p) || !Object.hasOwn(KINDS, p.kind) || CLAUDE_ONLY_KINDS.includes(p.kind)) fail('PACKAGE_PATCH_KIND_INVALID', String(i)) // commercial data comes only from the read-only website export
    if (!['claude', 'codex'].includes(p.producer)) fail('PACKAGE_PATCH_PRODUCER_INVALID', String(i))
    if (typeof p.version !== 'string' || !p.version || p.version.length > 64 || typeof p.label !== 'string' || !p.label || p.label.length > 160) fail('PACKAGE_PATCH_NAME_INVALID', String(i))
    if (!Array.isArray(p.rows) || !p.rows.length || !p.rows.every((r) => isPlain(r) && isPlain(r.key) && isPlain(r.payload))) fail('PACKAGE_PATCH_ROWS_INVALID', String(i))
    rows += p.rows.length
  })
  if (rows > MAX_ROWS_TOTAL) fail('PACKAGE_TOO_MANY_ROWS')
  return pkg
}

/** Reads the staged upload, requires its gzip sha256 to equal the pinned one, stages every patch. Counts, ids and manifest hashes only. */
export async function m2StageUpload(client, { uploadId, bundleSha256 }, log = () => {}) {
  const { gz, sha256 } = await readStagedGzip(client, uploadId)
  if (sha256 !== bundleSha256) fail('BUNDLE_SHA256_MISMATCH')
  const pkg = assertPackageShape(inflateJson(gz, 'PACKAGE_INVALID'))
  const staged = []
  for (const p of pkg.patches) {
    const r = await stagePatch(client, { kind: p.kind, producer: p.producer, label: p.label, version: p.version, rows: p.rows })
    staged.push({ patch_id: r.id, kind: p.kind, producer: p.producer, label: p.label, version: p.version, rows: p.rows.length, manifest_sha256: r.manifest_sha256, existing: r.existing, status: r.status })
    log({ step: 'stage', patch: r.id, status: r.status })
  }
  return { package_sha256: sha256, patches: staged }
}
