#!/usr/bin/env node
// Project CA (#618) M2: a deterministic LOCAL replica of the TEST catalogue, rebuilt from the same private inputs the hosted lane used, in the same order (real plan DDL, the M1 bundle, the
// normalisation, the DPG legacy gap fill, the commercial reconciliation). Used to rehearse the Codex integration on exact keys and to compute the gap ledger without moving data out of the
// private inputs; its per-step results and applied manifest hashes are compared with the hosted `m2-status` before anything is relied on. Loopback databases only.
//   node scripts/catalogue-alignment/target/replay-test-state.mjs --pg postgresql://postgres@127.0.0.1:55433/replica --bundle ca-import-bundle.json.gz \
//     [--legacy-b64 f --legacy-sha256 f] [--commercial-b64 f --commercial-sha256 f]
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import pg from 'pg'
import { assertBundleShape, runStages } from './import-lane.mjs'
import { loadCommercialSchema } from './load-schema.mjs'
import { m2Commercial } from './m2-commercial.mjs'
import { m2LegacyValues } from './m2-legacy.mjs'
import { m2Normalize, m2Status } from './m2-ops.mjs'

const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined }
const text = (path) => readFileSync(path, 'utf8').trim()

export async function replay(client, { bundle, legacy, commercial, log = () => {} }) {
  await loadCommercialSchema(client)
  log({ step: 'schema' })
  await runStages(client, assertBundleShape(bundle))
  log({ step: 'import' })
  const normalize = await m2Normalize(client)
  log({ step: 'normalize', facts: normalize.facts })
  const out = { normalize: { facts: normalize.facts, by_state: normalize.by_state } }
  if (legacy) { out.legacy = await m2LegacyValues(client, { payloadGzB64: legacy.b64, payloadSha256: legacy.sha256 }); log({ step: 'legacy', facts: out.legacy.facts }) }
  if (commercial) { out.commercial = await m2Commercial(client, { payloadGzB64: commercial.b64, payloadSha256: commercial.sha256 }); log({ step: 'commercial', outcome: out.commercial.outcome }) }
  out.status = await m2Status(client)
  return out
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const url = arg('pg')
  if (!url || !['localhost', '127.0.0.1', '::1'].includes(new URL(url).hostname)) { console.error('REPLICA_MUST_BE_LOOPBACK'); process.exit(2) }
  const client = new pg.Client({ connectionString: url })
  await client.connect()
  try {
    const bundle = JSON.parse(gunzipSync(readFileSync(arg('bundle'))).toString('utf8'))
    const legacy = arg('legacy-b64') && { b64: text(arg('legacy-b64')), sha256: text(arg('legacy-sha256')) }
    const commercial = arg('commercial-b64') && { b64: text(arg('commercial-b64')), sha256: text(arg('commercial-sha256')) }
    const r = await replay(client, { bundle, legacy, commercial, log: (x) => console.error(JSON.stringify(x)) })
    console.log(JSON.stringify({ completeness: r.status.completeness, essential_by_sku: r.status.essential_by_sku, commercial: r.commercial, legacy: r.legacy && { facts: r.legacy.facts, by_state: r.legacy.by_state }, vouchers: r.status.vouchers, applied_patches: r.status.applied_patches }))
  } finally { await client.end() }
}
