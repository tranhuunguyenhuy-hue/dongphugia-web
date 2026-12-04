// This is an offline builder. It reads one private, pinned candidate snapshot and
// writes the package envelopes and evidence to a newly created private directory.
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { planTaxonomy } from './p0b-taxonomy.mjs'

const [snapshotPath, expectedSha, label, outputDir] = process.argv.slice(2)
if (!snapshotPath || !/^[a-f0-9]{64}$/.test(expectedSha ?? '') || !label || !outputDir) {
  throw new Error('USAGE: node prepare-type-fills.mjs <snapshot.json> <sha256> <ca647-p0b-label> <new-private-directory>')
}
const bytes = readFileSync(snapshotPath)
if (createHash('sha256').update(bytes).digest('hex') !== expectedSha) throw new Error('SNAPSHOT_DIGEST_MISMATCH')
const snapshot = JSON.parse(bytes)
if (snapshot.test_ref !== 'uybumsnyqpwcidjxmfsv' || !Number.isSafeInteger(snapshot.batch) ||
    !Number.isSafeInteger(snapshot.change_log_max) || !Array.isArray(snapshot.rows)) {
  throw new Error('SNAPSHOT_CONTRACT_INVALID')
}
const plan = planTaxonomy(snapshot.rows, { label })
mkdirSync(outputDir, { mode: 0o700 })
const write = (name, data) => writeFileSync(join(outputDir, name), JSON.stringify(data, null, 2) + '\n', { mode: 0o600, flag: 'wx' })
const packages = plan.batches.map(({ text, sha256, b64, evidence }, index) => {
  const payload = JSON.parse(text)
  const file = `type-fill-${String(index + 1).padStart(3, '0')}.json`
  write(file, { payload, payload_sha256: sha256, payload_gz_b64: b64, evidence })
  return { label: payload.label, file, rows: payload.items.length, sha256 }
})
write('manifest.json', {
  snapshot_sha256: expectedSha, test_ref: snapshot.test_ref,
  batch: snapshot.batch, change_log_max: snapshot.change_log_max,
  packages, held: plan.held,
})
console.log(JSON.stringify({ candidate_rows: snapshot.rows.length, packages: packages.length, held: plan.held.length }))
