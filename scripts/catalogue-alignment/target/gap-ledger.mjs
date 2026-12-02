// Project CA (#618) M2: the GAP LEDGER. One record per primary Card of the frozen cohort (item / set Cards, kitchen and parts outside), with the exact keys, the six gates, what is missing and
// how close the Card is to complete. Read-only SQL over the catalogue; the same gates as the completeness report (completeness.mjs), so the ledger and the measured number agree.
// Output is PRIVATE working data for the next targeted production (never committed, never posted): keys, missing fields, evidence references, remaining image need, content deficiencies.
import { createHash } from 'node:crypto'

export const LEDGER_SCHEMA = 'ca-gap-ledger/1'
export const MIN_GALLERY_IMAGES = 3

export const GAP_LEDGER_SQL = `
with cards as (
  select p.id as product_id, p.brand, p.market, p.product_key, p.type48, p.kind, p.display_name
  from dpg_catalog.product p where p.kind in ('item', 'set') and p.type48 is distinct from 'OUT_OF_SCOPE_KITCHEN'
),
skus as (select s.id as sku_id, s.product_id, s.mfr_code, s.option_label from dpg_catalog.sku s join cards c on c.product_id = s.product_id),
unmet as (
  select k.product_id, k.mfr_code, r.attribute_key, coalesce(v.state, 'missing') as state, coalesce(v.evidence ->> 'reason', '') as reason
  from skus k join cards c on c.product_id = k.product_id
  join dpg_catalog.attribute_required r on r.type48 = c.type48 and r.requirement = 'essential' and r.scope = 'sku'
  left join dpg_catalog.attribute_effective v on v.sku_id = k.sku_id and v.attribute_key = r.attribute_key
  where not coalesce(v.state = 'known' or (v.state = 'unknown' and v.evidence ->> 'not_applicable' = 'true'), false) -- a SKU with no value row at all is missing (three-valued logic must not hide it)
),
hero as (
  select k.product_id, k.mfr_code,
    (select m.hero_grade from dpg_catalog.media m where m.status = 'selected' and m.kind = 'listing_derivative' and m.hero_grade in ('A', 'B', 'C') and (m.sku_id = k.sku_id or m.product_id = k.product_id) order by m.hero_grade limit 1) as grade,
    exists (select 1 from dpg_catalog.media m where m.kind = 'listing_derivative' and m.hero_grade is null and (m.sku_id = k.sku_id or m.product_id = k.product_id)) as temporary_grade_d
  from skus k
),
gallery as (
  select k.product_id,
    count(distinct coalesce(m.sha256, m.url)) filter (where m.status = 'selected' and coalesce(m.kind, 'photo') in ('photo', 'detail')) as images,
    count(distinct coalesce(m.sha256, m.url)) filter (where m.status = 'selected' and m.kind = 'technical_drawing') as technical,
    count(distinct coalesce(m.sha256, m.url)) filter (where m.status = 'candidate' and coalesce(m.kind, 'photo') in ('photo', 'detail')) as candidate_images
  from skus k join dpg_catalog.media m on m.sku_id = k.sku_id or m.product_id = k.product_id group by k.product_id
),
commerce as (
  select k.product_id, k.mfr_code,
    case when pr.sku_id is null then 'no_valid_price' else 'price' end as price_state, vo.state as voucher_state, coalesce(vo.reason, '') as voucher_reason,
    coalesce(el.can_quote, false) as can_quote, coalesce(el.can_list, false) as can_list, coalesce(el.identity_blocked, false) as identity_blocked,
    (pr.sku_id is not null and (vo.sku_id is null or (vo.state = 'valid' and vo.amount_vnd < coalesce(pr.price, pr.sale_price, pr.list_price)))) as priced_ok
  from skus k left join dpg_catalog.price pr on pr.sku_id = k.sku_id and pr.status = 'valid' left join dpg_catalog.voucher vo on vo.sku_id = k.sku_id left join dpg_catalog.sku_eligibility el on el.sku_id = k.sku_id
),
card_rows as (
  select c.*,
    (select count(*)::int from skus k where k.product_id = c.product_id) as option_count,
    coalesce((select jsonb_agg(jsonb_build_object('mfr_code', u.mfr_code, 'attribute_key', u.attribute_key, 'state', u.state, 'reason', u.reason) order by u.mfr_code, u.attribute_key) from unmet u where u.product_id = c.product_id), '[]'::jsonb) as values_gap,
    coalesce((select jsonb_agg(jsonb_build_object('mfr_code', h.mfr_code, 'hero_grade', h.grade, 'temporary_grade_d', h.temporary_grade_d) order by h.mfr_code) from hero h where h.product_id = c.product_id), '[]'::jsonb) as heroes,
    coalesce(g.images, 0)::int as gallery_images, coalesce(g.technical, 0)::int as technical_drawings, coalesce(g.candidate_images, 0)::int as candidate_images,
    (select to_jsonb(t) from (select ct.status, ct.evidence -> 'qa_failures' as qa_failures, (ct.title is not null) as has_title, (ct.short_description is not null) as has_short, (ct.long_description is not null) as has_long, (ct.seo_title is not null) as has_seo_title, (ct.seo_description is not null) as has_seo_description from dpg_catalog.content ct where ct.product_id = c.product_id limit 1) t) as content,
    coalesce((select jsonb_agg(jsonb_build_object('mfr_code', m.mfr_code, 'price', m.price_state, 'voucher', m.voucher_state, 'voucher_reason', nullif(m.voucher_reason, ''), 'priced_ok', m.priced_ok, 'quote', m.can_quote, 'can_list', m.can_list, 'identity_blocked', m.identity_blocked) order by m.mfr_code) from commerce m where m.product_id = c.product_id), '[]'::jsonb) as commerce
  from cards c left join gallery g on g.product_id = c.product_id
)
select r.brand, r.market, r.product_key, r.type48, r.kind, r.option_count, r.values_gap, r.heroes, r.gallery_images, r.technical_drawings, r.candidate_images, r.content, r.commerce,
  (r.type48 is not null and r.display_name is not null and r.option_count > 0 and not exists (select 1 from jsonb_array_elements(r.commerce) x where (x ->> 'identity_blocked')::boolean)) as g_identity,
  (r.option_count > 0 and jsonb_array_length(r.values_gap) = 0) as g_values,
  coalesce(r.content ->> 'status' = 'approved', false) as g_content,
  (r.option_count > 0 and not exists (select 1 from jsonb_array_elements(r.heroes) x where x ->> 'hero_grade' is null) and r.gallery_images >= ${MIN_GALLERY_IMAGES}) as g_media,
  (r.option_count > 0 and not exists (select 1 from jsonb_array_elements(r.commerce) x where not ((x ->> 'priced_ok')::boolean or (x ->> 'quote')::boolean))) as g_commerce,
  (r.option_count > 0 and not exists (select 1 from jsonb_array_elements(r.commerce) x where not (x ->> 'can_list')::boolean)) as g_publish
from card_rows r order by r.brand, r.product_key`

/** Pure: the ledger record of one Card row (priority and what the next production step must supply). */
export function ledgerRecord(r, { dictionaryVersion }) {
  const gates = { identity: r.g_identity, values: r.g_values, content: r.g_content, media: r.g_media, commerce: r.g_commerce, publish: r.g_publish }
  const complete = Object.values(gates).every(Boolean)
  const heroMissing = r.heroes.filter((h) => !h.hero_grade)
  const need = {
    values: r.values_gap.length,
    content: r.g_content ? 0 : 1,
    hero_options: heroMissing.length,
    gallery_images: Math.max(0, MIN_GALLERY_IMAGES - r.gallery_images),
  }
  const deficits = need.values + need.content + need.hero_options + need.gallery_images
  const blockers = Object.entries(gates).filter(([, v]) => !v).map(([k]) => k)
  const technicalReady = gates.identity && gates.values && gates.commerce && gates.publish
  return {
    schema: LEDGER_SCHEMA, brand: r.brand, market: r.market, card_key: `${r.brand}|${r.market}|${r.product_key}`, product_key: r.product_key, type48: r.type48, kind: r.kind,
    options: r.commerce.map((c) => `${r.brand}|${r.market}|${c.mfr_code}`), gates, complete, technical_ready: technicalReady, blockers,
    missing: {
      identity: gates.identity ? null : (!r.type48 ? 'no_verified_type' : r.option_count === 0 ? 'no_sku_in_catalogue' : 'identity_blocked'),
      values: r.values_gap,
      content: r.g_content ? null : { status: r.content?.status ?? 'none', qa_failures: r.content?.qa_failures ?? [], has_title: r.content?.has_title ?? false, has_short: r.content?.has_short ?? false, has_long: r.content?.has_long ?? false, has_seo_title: r.content?.has_seo_title ?? false, has_seo_description: r.content?.has_seo_description ?? false },
      media: gates.media ? null : { options_without_hero: heroMissing.map((h) => ({ option: `${r.brand}|${r.market}|${h.mfr_code}`, temporary_grade_d: h.temporary_grade_d })), gallery_images: r.gallery_images, gallery_images_needed: need.gallery_images, candidate_images_awaiting_review: r.candidate_images, technical_drawings: r.technical_drawings },
      commerce: gates.commerce ? null : r.commerce.filter((c) => !(c.priced_ok || c.quote)).map((c) => ({ option: `${r.brand}|${r.market}|${c.mfr_code}`, price: c.price, voucher: c.voucher, voucher_reason: c.voucher_reason })),
      publish: gates.publish ? null : r.commerce.filter((c) => !c.can_list).map((c) => `${r.brand}|${r.market}|${c.mfr_code}`),
    },
    need, deficits, priority: complete ? null : { technical_ready: technicalReady, deficits, order: `${technicalReady ? 0 : 1}|${String(deficits).padStart(4, '0')}|${r.brand}|${r.product_key}` },
    dictionary_version: dictionaryVersion,
  }
}

export async function exportGapLedger(client, { dictionaryVersion = 'dictionary/1', stateVersion = null } = {}) {
  const rows = (await client.query(GAP_LEDGER_SQL)).rows
  const records = rows.map((r) => ledgerRecord(r, { dictionaryVersion }))
  const ranked = records.filter((r) => r.priority).sort((a, b) => a.priority.order.localeCompare(b.priority.order))
  ranked.forEach((r, i) => { r.priority.rank = i + 1 })
  const text = `${records.map((r) => JSON.stringify(r)).join('\n')}\n`
  const summary = {
    schema: LEDGER_SCHEMA, cards: records.length, complete: records.filter((r) => r.complete).length, technical_ready: records.filter((r) => r.technical_ready).length, state_version: stateVersion, dictionary_version: dictionaryVersion,
    by_brand: Object.fromEntries(['TOTO', 'INAX'].map((b) => [b, { cards: records.filter((r) => r.brand === b).length, complete: records.filter((r) => r.brand === b && r.complete).length, blockers: records.filter((r) => r.brand === b).reduce((acc, r) => { for (const x of r.blockers) acc[x] = (acc[x] ?? 0) + 1; return acc }, {}) }])),
    sha256: createHash('sha256').update(text, 'utf8').digest('hex'),
  }
  return { text, records, summary }
}
