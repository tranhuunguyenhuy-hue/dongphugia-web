// @vitest-environment node
// Project CA (#618): validates the CANDIDATE manufacturer-catalogue layer on an isolated, throwaway PostgreSQL schema
// (CI service or a local server). It never connects to TEST or Production. Set CA_CANDIDATE_PG_URL locally, or the
// CI PostgreSQL service URL is used; without either the suite is skipped (reported, not passed).
import pg from 'pg'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { matchKey } from './html.mjs'
import { indexOfficial, reconcile } from './reconcile.mjs'
import { importOfficial, linkLegacy, rollbackBatch } from './stage-import.mjs'

const url = process.env.CA_CANDIDATE_PG_URL || process.env.POSTGRES_SNAPSHOT_INTEGRATION_URL
const ddl = readFileSync(new URL('./candidate-schema.sql', import.meta.url), 'utf8')
const fixture = JSON.parse(readFileSync(new URL('./fixtures/representative-cases.json', import.meta.url), 'utf8'))
const BRAND = { TOTO: 1, INAX: 2 }

// Legacy rows with the candidate target chosen by the deterministic reconciliation (never by hand).
function legacyRowsFor(brand) {
  const rec = reconcile(fixture.legacy, fixture.official, brand)
  const { items } = indexOfficial(fixture.official)
  return rec.results.map((r) => {
    if (r.class === 'exact_official_code' || r.items.length !== 1) return { id: r.id, sku: r.sku }
    const o = items.get(r.items[0])
    return { id: r.id, sku: r.sku, candidate_code: o?.product_code, candidate_rule: r.class }
  })
}

// Canonical, id-free view of the manufacturer layer, used to prove reruns and rebuilds are identical.
async function snapshot(c) {
  const q = async (sql) => (await c.query(sql)).rows
  return JSON.stringify({
    items: await q(`select b.slug, i.market, i.primary_code, i.item_kind from ca_candidate.mfr_items i join ca_candidate.brands b on b.id=i.brand_id order by b.slug, i.market, i.primary_code collate "C"`),
    codes: await q(`select i.primary_code, k.raw_code, k.role from ca_candidate.mfr_item_codes k join ca_candidate.mfr_items i on i.id=k.item_id order by i.primary_code collate "C", k.raw_code collate "C", k.role`),
    relations: await q(`select f.primary_code f, t.primary_code t, r.relation, r.status from ca_candidate.mfr_item_relations r join ca_candidate.mfr_items f on f.id=r.from_item_id join ca_candidate.mfr_items t on t.id=r.to_item_id order by f.primary_code collate "C", t.primary_code collate "C", r.relation`),
    links: await q(`select l.product_id, i.primary_code, l.status, l.match_rule from ca_candidate.product_mfr_links l join ca_candidate.mfr_items i on i.id=l.item_id order by l.product_id, i.primary_code collate "C"`),
    exceptions: await q(`select kind, subject from ca_candidate.exceptions order by kind collate "C", subject collate "C"`),
  })
}

describe.skipIf(!url)('Project CA candidate catalogue layer on isolated PostgreSQL', () => {
  let c
  const batches = {}
  beforeAll(async () => {
    c = new pg.Client({ connectionString: url })
    await c.connect()
    await c.query('drop schema if exists ca_candidate cascade')
    await c.query(ddl)
    await c.query(`insert into ca_candidate.brands values (1,'toto','TOTO'),(2,'inax','INAX')`)
    for (const l of fixture.legacy) {
      await c.query('insert into ca_candidate.products(id, sku, brand_id, name, primary_type, price) values ($1,$2,$3,$4,$5,$6)', [l.id, l.sku, BRAND[l.brand], l.name, l.primary_type, l.price])
    }
    for (const b of ['TOTO', 'INAX']) {
      batches[`official-${b}`] = await importOfficial(c, { brandId: BRAND[b], label: `official ${b}`, records: fixture.official.filter((o) => o.brand === b) })
    }
    batches.links = await linkLegacy(c, { label: 'legacy links', rows: [...legacyRowsFor('TOTO'), ...legacyRowsFor('INAX')] })
  })
  afterAll(async () => {
    if (c) { await c.query('drop schema if exists ca_candidate cascade'); await c.end() }
  })

  it('round-trips every published manufacturer code exactly, including punctuation and alternate codes', async () => {
    const conflicts = new Set((await c.query(`select subject from ca_candidate.exceptions where kind='code_conflict'`)).rows.map((r) => r.subject))
    expect([...conflicts]).toEqual(['VN:MS885DW25'])
    for (const o of fixture.official) {
      for (const code of [o.product_code, o.page_title_code].filter(Boolean)) {
        const r = await c.query('select k.raw_code, i.primary_code from ca_candidate.mfr_item_codes k join ca_candidate.mfr_items i on i.id=k.item_id where k.brand_id=$1 and k.code_key=$2', [BRAND[o.brand], matchKey(code)])
        expect(r.rows).toHaveLength(1)
        expect(r.rows[0].raw_code).toBe(code)
        // a conflicting code stays with the item that published it first; it is never moved or merged
        if (!conflicts.has(`VN:${matchKey(code)}`)) expect(r.rows[0].primary_code).toBe(o.product_code)
      }
    }
    const set = await c.query(`select array_agg(raw_code order by raw_code collate "C") codes from ca_candidate.mfr_item_codes k join ca_candidate.mfr_items i on i.id=k.item_id where i.primary_code='CW522EAW_TCF796CZNW1_WH172AT_MB171M'`)
    expect(set.rows[0].codes).toEqual(['CW522EA/TCF796CZ/WH172AT/MB171M#SS', 'CW522EAW_TCF796CZNW1_WH172AT_MB171M'])
  })

  it('creates no inferred group, bundle or configuration: only published items and evidence-backed relations', async () => {
    const items = await c.query(`select primary_code, item_kind from ca_candidate.mfr_items order by primary_code collate "C"`)
    expect(items.rows).toEqual([
      { primary_code: 'AC-969+CW-S15VN', item_kind: 'set' },
      { primary_code: 'AC-969VN', item_kind: 'item' },
      { primary_code: 'CW-S15VN', item_kind: 'item' },
      { primary_code: 'CW522EAW_TCF796CZNW1_WH172AT_MB171M', item_kind: 'set' },
      { primary_code: 'MS885DW25', item_kind: 'item' },
      { primary_code: 'MS885DW25#XW', item_kind: 'item' },
      { primary_code: 'TLG01309BB#MBL', item_kind: 'finish_variant' },
      { primary_code: 'TLG01309BB#PARENT', item_kind: 'unknown' },
    ])
    const rel = await c.query(`select f.primary_code f, t.primary_code t, r.relation, r.status from ca_candidate.mfr_item_relations r join ca_candidate.mfr_items f on f.id=r.from_item_id join ca_candidate.mfr_items t on t.id=r.to_item_id order by f.primary_code collate "C"`)
    expect(rel.rows).toEqual([
      // the combination names CW-S15VN in its own spec text -> candidate composition, not verified, not used by Listing
      { f: 'AC-969+CW-S15VN', t: 'CW-S15VN', relation: 'contains', status: 'candidate' },
      // the finish selector on the official page publishes the exact code -> verified finish relation
      { f: 'TLG01309BB#MBL', t: 'TLG01309BB#PARENT', relation: 'finish_variant_of', status: 'verified' },
    ])
    // 'AC-969' in the combination code is NOT assumed to be the item 'AC-969VN'
    expect(rel.rows.some((r) => r.t === 'AC-969VN')).toBe(false)
  })

  it('links legacy rows only by exact code; weaker matches stay candidates; duplicates and dealer combinations are exceptions', async () => {
    const links = await c.query(`select l.product_id, i.primary_code, l.status, l.match_rule from ca_candidate.product_mfr_links l join ca_candidate.mfr_items i on i.id=l.item_id order by 1`)
    expect(links.rows).toEqual([
      { product_id: 9001, primary_code: 'MS885DW25#XW', status: 'verified', match_rule: 'exact_official_code' },
      { product_id: 9002, primary_code: 'CW522EAW_TCF796CZNW1_WH172AT_MB171M', status: 'candidate', match_rule: 'candidate_same_component_codes' },
      { product_id: 9003, primary_code: 'TLG01309BB#MBL', status: 'verified', match_rule: 'exact_official_code' },
      { product_id: 9004, primary_code: 'TLG01309BB#PARENT', status: 'candidate', match_rule: 'candidate_base_code_finish_unverified' },
      { product_id: 9005, primary_code: 'AC-969VN', status: 'candidate', match_rule: 'candidate_documented_suffix' },
      { product_id: 9008, primary_code: 'MS885DW25#XW', status: 'candidate', match_rule: 'duplicate_candidate' },
      { product_id: 9011, primary_code: 'MS885DW25', status: 'candidate', match_rule: 'conflict_multiple_official' },
    ])
    const ex = await c.query(`select kind from ca_candidate.exceptions order by kind collate "C"`)
    expect(ex.rows.map((r) => r.kind)).toEqual(['code_conflict', 'duplicate_candidate'])
    // 9006/9007 (combinations the manufacturer does not publish), 9009 (no evidence) and 9010 (wrong brand) stay unlinked
    const unlinked = await c.query(`select id from ca_candidate.products p where not exists (select 1 from ca_candidate.product_mfr_links l where l.product_id=p.id) order by 1`)
    expect(unlinked.rows.map((r) => r.id)).toEqual([9006, 9007, 9009, 9010])
  })

  it('enforces identity constraints in the database, not only in code', async () => {
    const item = (code) => c.query('select id from ca_candidate.mfr_items where primary_code=$1', [code]).then((r) => r.rows[0].id)
    await expect(c.query(`insert into ca_candidate.product_mfr_links(product_id, item_id, status, match_rule) values (9010, $1, 'verified', 'exact_official_code')`, [await item('AC-969VN')])).rejects.toMatchObject({ code: '23514' })
    await expect(c.query(`insert into ca_candidate.product_mfr_links(product_id, item_id, status, match_rule) values (9008, $1, 'verified', 'exact_official_code')`, [await item('MS885DW25#XW')])).rejects.toMatchObject({ code: '23505' })
    const ev = (await c.query('select id from ca_candidate.source_records limit 1')).rows[0].id
    await expect(c.query(`insert into ca_candidate.mfr_item_codes(item_id, brand_id, market, raw_code, code_key, role, evidence_id) values ($1, 1, 'VN', 'ms885dw25#xw', 'MS885DW25#XW', 'legacy_dpg', $2)`, [await item('AC-969VN'), ev])).rejects.toMatchObject({ code: '23505' })
    await expect(c.query(`insert into ca_candidate.mfr_item_relations(from_item_id, to_item_id, relation, evidence_id) values ($1, $1, 'contains', $2)`, [await item('AC-969VN'), ev])).rejects.toMatchObject({ code: '23514' })
  })

  it('keeps filter and price on the same concrete item (no card matches through a sibling variant)', async () => {
    const cards = async (finish, maxPrice) => (await c.query(`
      with options as (
        select coalesce(r.to_item_id, i.id) as card_item, i.id as option_item, p.price, sr.raw_name as finish_label
        from ca_candidate.mfr_items i
        join ca_candidate.product_mfr_links l on l.item_id = i.id and l.status = 'verified'
        join ca_candidate.products p on p.id = l.product_id
        left join ca_candidate.mfr_item_relations r on r.from_item_id = i.id and r.relation = 'finish_variant_of' and r.status = 'verified'
        join ca_candidate.source_records sr on sr.id = (select k.evidence_id from ca_candidate.mfr_item_codes k where k.item_id = i.id and k.role = 'primary')
      )
      select count(distinct card_item)::int as n from options where finish_label is not distinct from $1 and price <= $2`, [finish, maxPrice])).rows[0].n
    expect(await cards('Đen mờ', 12000000)).toBe(0) // the black finish costs 15,590,000; the parent's lower price must not leak
    expect(await cards('Đen mờ', 16000000)).toBe(1)
  })

  it('is idempotent and rolls back exactly, rebuilding to an identical state', async () => {
    const before = await snapshot(c)
    for (const b of ['TOTO', 'INAX']) {
      expect(await importOfficial(c, { brandId: BRAND[b], label: `rerun ${b}`, records: fixture.official.filter((o) => o.brand === b).reverse() })).toEqual({ batchId: null, changes: 0 })
    }
    expect(await linkLegacy(c, { label: 'rerun links', rows: [...legacyRowsFor('INAX'), ...legacyRowsFor('TOTO')] })).toEqual({ batchId: null, changes: 0 })
    expect(await snapshot(c)).toBe(before)

    await rollbackBatch(c, batches.links.batchId)
    expect((await c.query('select count(*)::int n from ca_candidate.product_mfr_links')).rows[0].n).toBe(0)
    for (const b of ['INAX', 'TOTO']) await rollbackBatch(c, batches[`official-${b}`].batchId)
    for (const t of ['mfr_items', 'mfr_item_codes', 'mfr_item_relations', 'source_records', 'source_documents', 'exceptions']) {
      expect((await c.query(`select count(*)::int n from ca_candidate.${t}`)).rows[0].n, t).toBe(0)
    }
    expect((await c.query('select count(*)::int n from ca_candidate.products')).rows[0].n).toBe(fixture.legacy.length) // DPG rows untouched
    await expect(rollbackBatch(c, batches.links.batchId)).rejects.toThrow(/not applied/)

    for (const b of ['INAX', 'TOTO']) await importOfficial(c, { brandId: BRAND[b], label: `rebuild ${b}`, records: fixture.official.filter((o) => o.brand === b) })
    await linkLegacy(c, { label: 'rebuild links', rows: [...legacyRowsFor('TOTO'), ...legacyRowsFor('INAX')] })
    expect(await snapshot(c)).toBe(before)
  })
})
