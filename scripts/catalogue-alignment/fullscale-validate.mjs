#!/usr/bin/env node
// Project CA (#618): full-scale validation of the CANDIDATE layer on a LOCAL throwaway PostgreSQL.
// Loads the read-only legacy export and every parsed official record, imports, links, re-runs (must be a no-op) and
// rolls every batch back (must return to zero). Refuses any database that is not on localhost.
//
//   node scripts/catalogue-alignment/fullscale-validate.mjs --pg postgresql://postgres@127.0.0.1:55433/postgres \
//        --legacy <legacy.json> --evidence <build-evidence out dir>
import pg from 'pg'
import { readFileSync } from 'node:fs'
import { indexOfficial } from './reconcile.mjs'
import { importOfficial, linkLegacy, rollbackBatch } from './stage-import.mjs'

const TABLES = ['mfr_items', 'mfr_item_codes', 'mfr_item_relations', 'source_records', 'source_documents', 'product_mfr_links', 'exceptions']

export function assertLocal(url) {
  const host = new URL(url).hostname
  if (!['127.0.0.1', 'localhost', '::1'].includes(host)) throw new Error(`refusing non-local database host ${host}`)
}

async function main(argv) {
  const arg = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : undefined }
  const url = arg('pg'), legacyPath = arg('legacy'), evidence = arg('evidence')
  if (!url || !legacyPath || !evidence) throw new Error('usage: --pg <local url> --legacy <file> --evidence <dir>')
  assertLocal(url)
  const c = new pg.Client({ connectionString: url })
  await c.connect()
  try {
    await c.query('drop schema if exists ca_candidate cascade')
    await c.query(readFileSync(new URL('./candidate-schema.sql', import.meta.url), 'utf8'))
    await c.query(`insert into ca_candidate.brands values (1,'toto','TOTO'),(2,'inax','INAX')`)
    const legacy = JSON.parse(readFileSync(legacyPath, 'utf8'))
    for (const l of legacy) {
      await c.query('insert into ca_candidate.products(id, sku, brand_id, name, primary_type, price, is_active) values ($1,$2,$3,$4,$5,$6,$7)', [l.id, l.sku, l.b === 'toto' ? 1 : 2, l.n ?? '', l.pt, l.pr, l.a])
    }
    const count = async (t) => (await c.query(`select count(*)::int n from ca_candidate.${t}`)).rows[0].n
    const report = { legacy_rows: legacy.length }
    const batches = []
    for (const [b, brandId] of [['toto', 1], ['inax', 2]]) {
      const recs = readFileSync(`${evidence}/official-${b}.jsonl`, 'utf8').split('\n').filter(Boolean).map(JSON.parse).map((r) => ({ ...r, page_sha256: r.page_sha256 ?? '0'.repeat(64) }))
      let t = Date.now()
      const imported = await importOfficial(c, { brandId, label: `full ${b}`, records: recs })
      report[`${b}_import`] = { records: recs.length, changes: imported.changes, ms: Date.now() - t }
      batches.push(imported.batchId)
      report[`${b}_reimport_changes`] = (await importOfficial(c, { brandId, label: `rerun ${b}`, records: [...recs].reverse() })).changes
      const rec = JSON.parse(readFileSync(`${evidence}/reconcile-${b}.json`, 'utf8'))
      const { items } = indexOfficial(recs)
      const rows = rec.results.map((r) => (r.class === 'exact_official_code' || r.items.length !== 1)
        ? { id: r.id, sku: r.sku }
        : { id: r.id, sku: r.sku, candidate_code: items.get(r.items[0])?.product_code, candidate_rule: r.class })
      t = Date.now()
      const linked = await linkLegacy(c, { label: `links ${b}`, rows })
      report[`${b}_link`] = { changes: linked.changes, ms: Date.now() - t }
      batches.push(linked.batchId)
      report[`${b}_relink_changes`] = (await linkLegacy(c, { label: `relink ${b}`, rows })).changes
    }
    const countAll = async (tables) => { const o = {}; for (const t of tables) o[t] = await count(t); return o } // one client: sequential queries
    report.counts = await countAll(TABLES)
    report.links = (await c.query(`select status, count(*)::int n from ca_candidate.product_mfr_links group by 1 order by 1`)).rows
    report.items = (await c.query(`select b.slug brand, item_kind, count(*)::int n from ca_candidate.mfr_items i join ca_candidate.brands b on b.id=i.brand_id group by 1,2 order by 1,2`)).rows
    report.relations = (await c.query(`select relation, status, count(*)::int n from ca_candidate.mfr_item_relations group by 1,2 order by 1,2`)).rows
    report.exceptions = (await c.query(`select kind, count(*)::int n from ca_candidate.exceptions group by 1 order by 1`)).rows
    for (const id of batches.filter(Boolean).reverse()) await rollbackBatch(c, id)
    report.after_rollback = await countAll([...TABLES, 'products'])
    console.log(JSON.stringify(report, null, 1))
  } finally {
    await c.query('drop schema if exists ca_candidate cascade').catch(() => {})
    await c.end()
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.slice(2)).catch((e) => { console.error(e); process.exit(1) })
