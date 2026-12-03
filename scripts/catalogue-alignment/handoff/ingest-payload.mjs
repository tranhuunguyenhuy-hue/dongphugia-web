// Project CA (#618) Foundation: turns a package (`catalogue-ingest/1`) or a read request (`catalogue-item-read/1`) into the pinned payload of the TEST lane: gzip + base64 and the sha256 of the text.
//   node scripts/catalogue-alignment/handoff/ingest-payload.mjs <file.json>
// Prints one JSON line { schema, label, bytes, payload_sha256, payload_gz_b64, inputs_json } where `inputs_json` is the Agent Ops dispatch input for the operation you choose
// (m2-ingest-check, m2-ingest, m2-item-read). It validates the shape first and refuses a payload the dispatch input cannot carry (56,000 base64 characters). Nothing leaves this machine.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { INGEST_SCHEMA, READ_SCHEMA, validatePackage, validateReadRequest } from '../target/m2-ingest.mjs'

export const MAX_B64 = 56000

/** Pure: object -> { text, sha256, b64 } or throws with the reasons. */
export function encodePayload(obj) {
  const reasons = obj?.schema === INGEST_SCHEMA ? validatePackage(obj).map((e) => `${e.stage}${e.seq === undefined ? '' : `#${e.seq}`}:${e.reason}`)
    : obj?.schema === READ_SCHEMA ? validateReadRequest(obj) : ['SCHEMA_UNKNOWN']
  if (reasons.length) throw new Error(`INVALID:${reasons.slice(0, 10).join(',')}`)
  const text = JSON.stringify(obj)
  const b64 = gzipSync(text, { level: 9 }).toString('base64')
  if (b64.length > MAX_B64) throw new Error(`PAYLOAD_TOO_LARGE:${b64.length}>${MAX_B64}: split the package`)
  return { text, sha256: createHash('sha256').update(text, 'utf8').digest('hex'), b64 }
}

const file = process.argv[2]
if (file && import.meta.url === `file://${process.argv[1]}`) {
  try {
    const obj = JSON.parse(readFileSync(file, 'utf8'))
    const { text, sha256, b64 } = encodePayload(obj)
    console.log(JSON.stringify({ schema: obj.schema, label: obj.label ?? null, bytes: text.length, payload_sha256: sha256, payload_gz_b64: b64, inputs_json: { payload_gz_b64: b64, payload_sha256: sha256 } }))
  } catch (error) { console.error(`INGEST_PAYLOAD status=FAIL reason=${error.message}`); process.exit(1) }
}
