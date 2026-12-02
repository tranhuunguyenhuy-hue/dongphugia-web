// Project CA (#618): reading what the authenticated Admin page staged in dpg_catalog.import_stage. One place for the chunk rules, used by the M1 importer
// (a bundle) and the M2 patch-package staging (private Codex / legacy data). The chunks are base64 pieces of ONE gzip; the sha256 of the gzip is what the request pins.
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'

const fail = (code, detail = '') => { throw new Error(detail ? `${code}:${detail}` : code) }
export const MAX_INFLATED_BYTES = 48 * 1024 * 1024

/** The complete, in-order chunks of one upload as { gz, sha256 }; refuses a missing, partial or reordered upload. */
export async function readStagedGzip(client, uploadId) {
  const chunks = (await client.query('select seq, total, payload from dpg_catalog.import_stage where upload_id = $1 order by seq', [uploadId])).rows
  if (!chunks.length) fail('UPLOAD_NOT_FOUND')
  const total = Number(chunks[0].total)
  if (chunks.length !== total || chunks.some((c, i) => Number(c.seq) !== i || Number(c.total) !== total)) fail('UPLOAD_INCOMPLETE')
  const gz = Buffer.from(chunks.map((c) => c.payload).join(''), 'base64')
  return { gz, sha256: createHash('sha256').update(gz).digest('hex') }
}

/** The gzip inflated and parsed as JSON (size-capped). */
export function inflateJson(gz, invalidCode = 'BUNDLE_INVALID') {
  try { return JSON.parse(gunzipSync(gz, { maxOutputLength: MAX_INFLATED_BYTES }).toString('utf8')) } catch { return fail(invalidCode) }
}
