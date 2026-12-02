// Project CA (#618) M2: the small pinned payload route. A read-only export of a few hundred to a few thousand short lines (or a JSON list) travels as ONE dispatch input: gzip + base64,
// with the sha256 of the DECODED text pinned in the same request; the lane refuses anything else. Used by m2-commercial and m2-legacy-values.
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'

const MAX_DECODED_BYTES = 2 * 1024 * 1024
const fail = (code, detail = '') => { throw new Error(detail ? `${code}:${detail}` : code) }

/** Pure: gzip+base64 text -> the decoded text, refused unless its sha256 is exactly the pinned one. */
export function decodePayload(gzB64, sha256) {
  if (typeof gzB64 !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(gzB64)) fail('PAYLOAD_NOT_BASE64')
  if (!/^[0-9a-f]{64}$/.test(sha256 ?? '')) fail('PAYLOAD_SHA256_REQUIRED')
  let text
  try { text = gunzipSync(Buffer.from(gzB64, 'base64'), { maxOutputLength: MAX_DECODED_BYTES }).toString('utf8') } catch { fail('PAYLOAD_NOT_GZIP') }
  if (createHash('sha256').update(text, 'utf8').digest('hex') !== sha256) fail('PAYLOAD_SHA256_MISMATCH')
  return text
}
