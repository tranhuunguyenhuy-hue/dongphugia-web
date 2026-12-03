// Project CA (#618) M2: the engineering-lane operations of the incremental catalogue (TEST). Each one is a handful of set-based statements, so it costs a few
// round trips whatever the size (the lane is ~175 ms from the TEST database). No arbitrary SQL, no row content in any output: counts, states and hashes only.
//   m2-status       read-only: essential coverage, Card completeness by gate (the Owner's definition), attribute states, patches and batches
//   m2-normalize    dictionary + official-page values: reads the SKUs already in TEST, extracts typed values with evidence, stages and applies them as patches
//   m2-apply-patch  applies one STAGED patch (a private package staged through the Admin upload or the Owner-mediated route), atomically
//   m2-commercial   D01: latest website commercial record first, old valid data as fallback, history kept (see m2-commercial.mjs)
//   m2-legacy-values DPG legacy gap fill from a small pinned export (see m2-legacy.mjs)
//   m2-stage-upload stages every patch of a private package the Owner uploaded through the Admin page (see m2-upload.mjs); applying stays a separate step
//   m2-stage-uploads stages SEVERAL uploads in one run from a pinned list (`<upload id> <sha256>` lines) with the importer's own content acceptance (a failing approved row becomes a draft with reasons)
//   m2-apply-staged applies every STAGED patch in id order (optionally only up to a patch id), atomically one by one; stops at the first patch that is not applied
//   m2-media-storage reads the public CDN of the isolated staging zone, verifies each selected object (type, size, sha256) and only then moves its row from the archive to the zone (see m2-media-storage.mjs)
//   m2-ingest-check / m2-ingest / m2-item-read  the direct write path for the developer agents: one package of items + patches, dry-run or applied in ONE transaction, and exact-item reads (see m2-ingest.mjs)
//   m2-rollback     undoes the latest applied batch if it was written by the patch engine
import { ESSENTIAL_COVERAGE_SQL, COMPLETENESS_SQL, SKU_ESSENTIAL_SQL, TARGETS, summariseCompleteness } from '../../../supabase/functions/_shared/catalogue/completeness.mjs'
import { applicabilityRows, dictionaryRows, extractSkuFacts } from '../../../supabase/functions/_shared/catalogue/attributes.mjs'
import { applyPatch, rollbackBatchSet, stagePatch } from './patch-engine.mjs'

export const M2_OPERATIONS = Object.freeze(['m2-status', 'm2-normalize', 'm2-apply-patch', 'm2-commercial', 'm2-legacy-values', 'm2-stage-upload', 'm2-stage-uploads', 'm2-apply-staged', 'm2-media-storage', 'm2-ingest-check', 'm2-ingest', 'm2-item-read', 'm2-rollback'])
const EXTRACTOR_VERSION = 'official_page-extractor/1'
const DICTIONARY_VERSION = 'dictionary/1'
const fail = (code, detail = '') => { throw new Error(detail ? `${code}:${detail}` : code) }

const SKU_SQL = `select s.brand, s.market, s.mfr_code, s.specs, s.dimensions, p.type48, p.official_title, p.display_name, p.source_document_id::int as source_document_id, d.url as source_url
  from dpg_catalog.sku s join dpg_catalog.product p on p.id = s.product_id left join dpg_catalog.source_document d on d.id = p.source_document_id order by s.id`

export async function m2Status(client) {
  const one = async (sql) => (await client.query(sql)).rows
  const [completeness, essential, skuEssential, states, patches, batches, commercial, vouchers, manifests, mediaDelivery] = await Promise.all([
    one(COMPLETENESS_SQL), one(ESSENTIAL_COVERAGE_SQL), one(SKU_ESSENTIAL_SQL),
    one(`select attribute_key, source, state, count(*)::int as n from dpg_catalog.attribute_value group by 1, 2, 3 order by 1, 2, 3`),
    one(`select kind, producer, status, count(*)::int as n, coalesce(sum(row_count), 0)::int as rows from dpg_catalog.patch group by 1, 2, 3 order by 1, 2, 3`),
    one(`select id::text as id, label, state, (select count(*)::int from dpg_catalog.change_log l where l.batch_id = b.id) as changes from dpg_catalog.import_batch b where label like 'm2:%' order by b.id`),
    one(`select source, outcome, coalesce(reason, '') as reason, applied, count(*)::int as n from dpg_catalog.price_version group by 1, 2, 3, 4 order by 1, 2, 3, 4`).catch(() => []),
    one(`select state, coalesce(reason, '') as reason, count(*)::int as n from dpg_catalog.voucher group by 1, 2 order by 1, 2`),
    one(`select id::int as id, kind, label, manifest_sha256, status from dpg_catalog.patch where status = 'applied' order by id`),
    // where the selected media can be displayed from: the verified CDN zone, a live DPG CDN url, the private archive (not displayable yet), or a third-party origin (not displayable on the site)
    one(`select coalesce(kind, 'photo') as kind, case when storage_ref like 'bunny:%' then 'cdn_zone' when url like 'archive://%' then 'archive' when url like 'https://dpg-products.b-cdn.net/%' then 'live_cdn' else 'external' end as storage, count(*)::int as n
      from dpg_catalog.media where status = 'selected' group by 1, 2 order by 1, 2`),
  ])
  const sum = summariseCompleteness(completeness)
  const progress = Object.fromEntries(Object.entries(TARGETS).map(([brand, t]) => [brand, { target_cards: t.cards, needed: t.needed, complete: sum.brands[brand]?.complete ?? 0, technical_ready: sum.brands[brand]?.technical_ready ?? 0, cards: sum.brands[brand]?.cards ?? 0 }]))
  return { completeness: sum, by_group: completeness, progress, essential_by_attribute: essential, essential_by_sku: skuEssential, attribute_states: states, patches, batches, commercial_history: commercial, vouchers, applied_patches: manifests, media_delivery: mediaDelivery }
}

const countBy = (rows, f) => rows.reduce((acc, r) => { const k = f(r); acc[k] = (acc[k] ?? 0) + 1; return acc }, {})

export async function m2Normalize(client, log = () => {}) {
  const dictionary = await stagePatch(client, { kind: 'attribute_def', producer: 'claude', label: 'dictionary', version: DICTIONARY_VERSION, rows: dictionaryRows() })
  const dictionaryResult = await applyPatch(client, dictionary.id)
  log({ step: 'dictionary', ...dictionaryResult })
  const applicability = await stagePatch(client, { kind: 'attribute_applicability', producer: 'claude', label: 'applicability', version: DICTIONARY_VERSION, rows: applicabilityRows() })
  const applicabilityResult = await applyPatch(client, applicability.id)
  log({ step: 'applicability', ...applicabilityResult })
  const skus = (await client.query(SKU_SQL)).rows
  const facts = skus.flatMap((r) => extractSkuFacts({
    brand: r.brand, mfr_code: r.mfr_code, type48: r.type48, title: r.official_title ?? '', display_name: r.display_name ?? '', specs: r.specs, dimensions: r.dimensions,
    evidence: { source_document_id: r.source_document_id, url: r.source_url },
  }))
  if (!facts.length) fail('NO_FACTS_EXTRACTED')
  const values = await stagePatch(client, { kind: 'attribute_value', producer: 'claude', label: 'official-specs-normalization', version: EXTRACTOR_VERSION, rows: facts })
  const valuesResult = await applyPatch(client, values.id)
  log({ step: 'values', ...valuesResult })
  return {
    skus_read: skus.length, facts: facts.length,
    by_state: countBy(facts, (f) => f.payload.state), by_attribute: countBy(facts, (f) => f.key.attribute_key),
    patches: { dictionary: dictionaryResult, applicability: applicabilityResult, values: valuesResult },
  }
}

export async function m2ApplyPatch(client, patchId) {
  if (!Number.isInteger(patchId) || patchId < 1) fail('PATCH_ID_INVALID')
  return applyPatch(client, patchId)
}

/** Applies the staged patches in id order (masters were staged before their derivatives). `upTo` limits the run to ids <= upTo (a pilot first, the rest after). Stops at the first non-applied patch. */
export async function m2ApplyStaged(client, { upTo = null } = {}, log = () => {}) {
  const staged = (await client.query(`select id::int as id, kind, label from dpg_catalog.patch where status = 'staged' and ($1::int is null or id <= $1::int) order by id`, [upTo])).rows
  const patches = []
  for (const p of staged) {
    const r = await applyPatch(client, p.id)
    patches.push({ patch_id: p.id, kind: p.kind, label: p.label, status: r.status, inserted: r.inserted ?? 0, updated: r.updated ?? 0, noop: r.noop ?? false, total_rejected: r.total_rejected ?? 0, rejected: (r.rejected ?? []).slice(0, 3) })
    log({ step: 'apply', patch: p.id, status: r.status })
    if (r.status !== 'applied') break
  }
  const halted = patches.find((x) => x.status !== 'applied')
  return { staged: staged.length, applied: patches.filter((x) => x.status === 'applied').length, halted_at: halted ? halted.patch_id : null, patches }
}

export async function m2Rollback(client) {
  const latest = (await client.query(`select b.id::text as id, b.label from dpg_catalog.import_batch b where b.state = 'applied' order by b.id desc limit 1`)).rows[0] // b.id: a bare `id` would sort the text alias, and '9' sorts after '10'
  if (!latest) fail('NO_APPLIED_BATCH')
  if (!latest.label.startsWith('m2:')) fail('LATEST_BATCH_IS_NOT_A_PATCH_BATCH', latest.label)
  return rollbackBatchSet(client, latest.id)
}
