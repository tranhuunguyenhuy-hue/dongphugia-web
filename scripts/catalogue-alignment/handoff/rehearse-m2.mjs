#!/usr/bin/env node
// Project CA (#618) M2.6: rehearses the private patch package on the LOCAL replica of the TEST catalogue exactly as the lane does (stage, then apply by id, pilot patches first, then bulk), prints
// counts only, and optionally exports the gap ledger. The hosted run is the same code through `m2-stage-upload` and `m2-apply-patch`; this proves the package before the Owner uploads it.
//   node rehearse-m2.mjs --pg <replica url> --package dpg-ca-m2-patches.json.gz [--ledger-out dir]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import pg from 'pg'
import { exportGapLedger } from '../target/gap-ledger.mjs'
import { m2Status } from '../target/m2-ops.mjs'
import { assertPackageShape } from '../target/m2-upload.mjs'
import { applyPatch, stagePatch } from '../target/patch-engine.mjs'

const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined }
const url = arg('pg')
if (!url || !['localhost', '127.0.0.1', '::1'].includes(new URL(url).hostname)) { console.error('REPLICA_MUST_BE_LOOPBACK'); process.exit(2) }
const client = new pg.Client({ connectionString: url }); await client.connect()
try {
  const pkg = assertPackageShape(JSON.parse(gunzipSync(readFileSync(arg('package'))).toString('utf8')))
  const brief = (s) => ({ cards: s.completeness.total, brands: s.completeness.brands })
  const results = []
  let phase = 'pilot'
  for (const p of pkg.patches) {
    if (phase === 'pilot' && p.label.startsWith('bulk')) { phase = 'bulk'; console.log(JSON.stringify({ after_pilot: brief(await m2Status(client)).brands })) }
    const st = await stagePatch(client, { kind: p.kind, producer: p.producer, label: p.label, version: p.version, rows: p.rows })
    const r = await applyPatch(client, st.id)
    results.push({ label: p.label, kind: p.kind, rows: p.rows.length, status: r.status, inserted: r.inserted, updated: r.updated, noop: r.noop, rejected: r.rejected?.slice(0, 3), total_rejected: r.total })
    console.log(JSON.stringify(results.at(-1)))
  }
  const status = await m2Status(client)
  console.log(JSON.stringify({ final: brief(status).brands, total: status.completeness.total, essential_by_sku: status.essential_by_sku }))
  if (arg('ledger-out')) {
    const ledger = await exportGapLedger(client, { stateVersion: status.applied_patches.map((x) => x.manifest_sha256.slice(0, 12)).join('.') })
    mkdirSync(arg('ledger-out'), { recursive: true })
    writeFileSync(`${arg('ledger-out')}/gap-ledger.jsonl`, ledger.text)
    writeFileSync(`${arg('ledger-out')}/gap-ledger.summary.json`, JSON.stringify(ledger.summary, null, 2))
    console.log(JSON.stringify(ledger.summary))
  }
} finally { await client.end() }
