#!/usr/bin/env node
// Project CA (#618): full-scale feasibility run of the manufacturer-first TARGET on a LOCAL throwaway PostgreSQL.
//   node scripts/catalogue-alignment/target/run-feasibility.mjs --pg postgresql://postgres@127.0.0.1:55433/postgres \
//     --evidence <build-evidence out dir> --legacy <legacy.json> --commercial <legacy_commercial.json> [--out report.json]
// Refuses non-local hosts. Prints and optionally writes an aggregate report (no raw source content).
import pg from 'pg'
import { readFileSync, writeFileSync } from 'node:fs'
import { assertLocal } from '../fullscale-validate.mjs'
import { importOfficial, linkLegacy, rollbackBatch, selectMedia } from './import.mjs'
import { loadPlanSchema } from './load-schema.mjs'

/** Local/CI only: rebuild dpg_catalog from the reviewed release plan DDL (the single schema source), with per-run role names. */
export async function loadSchema(c, opts) {
  return loadPlanSchema(c, opts)
}

export const REPORT_SQL = {
  cards_by_group: `
    select p.brand, coalesce(split_part(p.type48,'.',1),'(unassigned)') grp, p.kind,
           count(distinct p.id)::int products,
           count(distinct p.id) filter (where exists (select 1 from dpg_catalog.sku s where s.product_id=p.id and s.status='active'))::int with_active_sku,
           count(s.id)::int skus, count(s.id) filter (where s.is_option)::int option_skus, count(s.id) filter (where s.status='held')::int held_skus
    from dpg_catalog.product p left join dpg_catalog.sku s on s.product_id=p.id group by 1,2,3 order by 1,2,3`,
  readiness_by_group: `
    select r.brand, coalesce(split_part(r.type48,'.',1),'(unassigned)') grp,
           count(*)::int skus,
           count(*) filter (where r.status='active')::int active,
           count(*) filter (where r.type_ok)::int type_ok,
           count(*) filter (where r.essentials_ok)::int essentials_ok,
           count(*) filter (where r.media_dpg)::int media_dpg,
           count(*) filter (where r.media_any)::int media_any,
           count(*) filter (where r.priced)::int priced,
           count(*) filter (where r.status='active' and r.kind in ('item','set') and r.type_ok and r.name_ok and r.essentials_ok and r.media_dpg)::int mvpd_ready_dpg_media,
           count(*) filter (where r.status='active' and r.kind in ('item','set') and r.type_ok and r.name_ok and r.essentials_ok and r.media_any)::int mvpd_ready_any_media,
           count(*) filter (where r.status='active' and r.kind in ('item','set') and r.type_ok and r.name_ok and r.essentials_ok and r.media_any and r.priced)::int ready_and_priced,
           count(*) filter (where r.essentials_ok_with_dpg)::int essentials_ok_with_dpg,
           count(*) filter (where r.status='active' and r.kind in ('item','set') and r.type_ok and r.name_ok and r.essentials_ok_with_dpg and r.media_dpg)::int mvpd_ready_dpg_media_and_specs,
           count(*) filter (where r.status='active' and r.kind in ('item','set') and r.type_ok and r.name_ok and r.essentials_ok_with_dpg and r.media_dpg and r.priced)::int mvpd_ready_dpg_priced,
           count(*) filter (where r.kind='part')::int parts
    from dpg_catalog.sku_readiness r group by 1,2 order by 1,2`,
  fields: `
    select s.brand, count(*)::int skus,
           count(*) filter (where s.msrp_vnd is not null)::int msrp, count(*) filter (where s.description_chars>0)::int description,
           count(*) filter (where s.specs <> '[]'::jsonb)::int spec_lines, count(*) filter (where s.dimensions is not null)::int dimensions,
           count(*) filter (where cardinality(s.essential_missing)>0)::int essentials_missing
    from dpg_catalog.sku s group by 1 order by 1`,
  essentials_missing: `select s.brand, unnest(s.essential_missing) fact, count(*)::int n from dpg_catalog.sku s group by 1,2 order by 1,3 desc,2`,
  cards_ready: `
    with ready as (
      select r.*, (r.status='active' and r.kind in ('item','set') and r.type_ok and r.name_ok and r.essentials_ok_with_dpg) base
      from dpg_catalog.sku_readiness r)
    select brand, coalesce(split_part(type48,'.',1),'(unassigned)') grp,
           count(distinct product_id) filter (where base and media_dpg)::int cards_ready_dpg_media,
           count(distinct product_id) filter (where base and media_mfr)::int cards_ready_mfr_images,
           count(distinct product_id) filter (where base and (media_mfr or media_dpg))::int cards_ready_mfr_or_dpg_media,
           count(*) filter (where base and media_dpg and not priced)::int rfq_only_skus
    from ready where type48 is distinct from 'OUT_OF_SCOPE_KITCHEN' group by 1,2 order by 1,2`,
  links: `select l.match, count(*)::int links, count(distinct l.legacy_product_id)::int legacy_rows, count(distinct l.sku_id)::int skus from dpg_catalog.legacy_link l group by 1 order by 1`,
  prices: `select p.basis, p.source, count(*)::int n, min(p.as_of)::date oldest, max(p.as_of)::date newest from dpg_catalog.price p group by 1,2 order by 1,2`,
  exceptions: `select kind, count(*)::int n from dpg_catalog.exception group by 1 order by 1`,
  lifecycle: `select brand, lifecycle, count(*)::int n from dpg_catalog.product group by 1,2 order by 1,2`,
  media_selection: `select s.brand, coalesce(m.selection_reason, '(none)') reason, m.status, m.source, count(*)::int n
    from dpg_catalog.media m join dpg_catalog.sku s on s.id = m.sku_id or (m.sku_id is null and s.product_id = m.product_id)
    where m.status <> 'candidate' or m.selection_reason is not null group by 1,2,3,4 order by 1,2,3,4`,
  skus_with_selected_image: `select s.brand, count(*)::int skus, count(*) filter (where exists (select 1 from dpg_catalog.media m where m.sku_id = s.id and m.status = 'selected'))::int with_selected,
    count(*) filter (where s.status = 'active' and exists (select 1 from dpg_catalog.media m where m.sku_id = s.id and m.status = 'selected' and m.selection_reason = 'not_exact_card_photo_for_option'))::int not_finish_exact
    from dpg_catalog.sku s group by 1 order by 1`,
  size: `select pg_size_pretty(sum(pg_total_relation_size(c.oid))) size, sum(pg_total_relation_size(c.oid))::bigint bytes from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='dpg_catalog' and c.relkind in ('r','m')`,
}

export async function report(c) {
  const out = {}
  for (const [k, sql] of Object.entries(REPORT_SQL)) out[k] = (await c.query(sql)).rows
  return out
}

async function main(argv) {
  const arg = (k) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : undefined }
  const url = arg('pg')
  assertLocal(url)
  const evidence = arg('evidence')
  const records = ['toto', 'inax'].flatMap((b) => readFileSync(`${evidence}/official-${b}.jsonl`, 'utf8').split('\n').filter(Boolean).map(JSON.parse))
  const legacy = JSON.parse(readFileSync(arg('legacy'), 'utf8'))
  const commercial = JSON.parse(readFileSync(arg('commercial'), 'utf8'))
  const specs = arg('specs') ? JSON.parse(readFileSync(arg('specs'), 'utf8')) : {}
  const images = arg('images') ? JSON.parse(readFileSync(arg('images'), 'utf8')) : null // DPG product_images export (read-only), optional
  const c = new pg.Client({ connectionString: url })
  await c.connect()
  const timing = {}
  try {
    await loadSchema(c)
    let t = Date.now()
    timing.toto = { ...(await importOfficial(c, { brand: 'TOTO', records })), ms: Date.now() - t }
    t = Date.now()
    timing.inax = { ...(await importOfficial(c, { brand: 'INAX', records })), ms: Date.now() - t }
    t = Date.now()
    timing.legacy = { ...(await linkLegacy(c, { legacy, commercial, specs, images })), ms: Date.now() - t }
    if (images) { t = Date.now(); timing.selection = { ...(await selectMedia(c)), ms: Date.now() - t } }
    const first = await report(c)
    t = Date.now()
    timing.rerun = {
      toto: (await importOfficial(c, { brand: 'TOTO', records, label: 'rerun TOTO' })).changes,
      inax: (await importOfficial(c, { brand: 'INAX', records, label: 'rerun INAX' })).changes,
      legacy: (await linkLegacy(c, { legacy, commercial, specs, images, label: 'rerun legacy' })).changes,
      ...(images ? { selection: (await selectMedia(c, { label: 'rerun selection' })).changes } : {}),
      ms: Date.now() - t,
    }
    // rollback the latest batch (legacy merge) and restore it: proves exact undo at full scale
    t = Date.now()
    const latest = (await c.query(`select max(id)::text id from dpg_catalog.import_batch where state = 'applied'`)).rows[0].id
    await rollbackBatch(c, latest)
    const afterRollback = (await c.query('select (select count(*) from dpg_catalog.price)::int prices, (select count(*) from dpg_catalog.legacy_link)::int links, (select count(*) from dpg_catalog.sku)::int skus')).rows[0]
    timing.rollback_ms = Date.now() - t
    const relinked = images ? await selectMedia(c, { label: 'selection after rollback' }) : await linkLegacy(c, { legacy, commercial, specs, label: 'legacy merge after rollback' })
    const second = await report(c)
    // physical size differs only by dead tuples after the rollback, so it is excluded from the comparison
    const differing = Object.keys(first).filter((k) => k !== 'size' && JSON.stringify(first[k]) !== JSON.stringify(second[k]))
    const result = { timing, after_rollback: afterRollback, relinked_changes: relinked.changes, identical_after_relink: differing.length === 0, differing, report: second }
    console.log(JSON.stringify(result, null, 1))
    if (arg('out')) writeFileSync(arg('out'), JSON.stringify(result, null, 1))
  } finally {
    await c.end()
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.slice(2)).catch((e) => { console.error(e); process.exit(1) })
