// Project CA (#618) M2: "fully completed primary Card" as ONE query, gate by gate, exactly as the Owner defined it (issue #618, M2 directive). The frozen cohort is the
// primary item/set Cards (kind item or set, kitchen and parts held outside); a Card is complete only when EVERY applicable gate passes for the Card and for ALL its SKUs.
// The same SQL feeds the engineering lane report and (later) the Admin summary, so the number reported is the number measured. Read-only.
//
//   identity   a verified type (48-type), at least one SKU, no SKU blocked on identity, a display name
//   values     every essential attribute of the Card's type has an effective KNOWN value (or an evidenced "not applicable") on EVERY SKU
//   content    edited Vietnamese content approved (title, short and long description, SEO title and description)
//   media      a selected 4:5 hero derivative of grade A, B or C for EVERY exact option (or one for the Card) and at least three distinct useful selected gallery images (technical drawings and grade D are tracked apart, never counted)
//   commerce   every SKU has a valid price (with a valid voucher below it, or none) or is quote-eligible; never a price from another option
//   publish    every SKU may be listed (same-option query and publication readiness)
export const COHORT_KINDS = ['item', 'set']

export const COMPLETENESS_SQL = `
with cards as (
  select p.id as product_id, p.brand, p.type48, p.display_name
  from dpg_catalog.product p where p.kind in ('item', 'set') and p.type48 is distinct from 'OUT_OF_SCOPE_KITCHEN'
),
skus as (select s.id as sku_id, s.product_id from dpg_catalog.sku s join cards c on c.product_id = s.product_id),
essential as (select r.type48, r.attribute_key from dpg_catalog.attribute_required r where r.requirement = 'essential' and r.scope = 'sku'),
sku_values as (
  select k.sku_id, k.product_id,
    count(*) filter (where e.attribute_key is not null) as essential_total,
    count(*) filter (where e.attribute_key is not null and (v.state = 'known' or (v.state = 'unknown' and v.evidence ->> 'not_applicable' = 'true'))) as essential_ok
  from skus k join cards c on c.product_id = k.product_id
  left join essential e on e.type48 = c.type48 -- attribute_required is already resolved per exact 48-type (an exact row overrides its group)
  left join dpg_catalog.attribute_effective v on v.sku_id = k.sku_id and v.attribute_key = e.attribute_key
  group by k.sku_id, k.product_id
),
sku_commerce as (
  select k.sku_id, k.product_id,
    -- a voucher that is held or in conflict is an UNRESOLVED treatment: the SKU is not "correct" until it is resolved; no voucher row = none recovered
    (pr.sku_id is not null and (vo.sku_id is null or (vo.state = 'valid' and vo.amount_vnd < coalesce(pr.price, pr.sale_price, pr.list_price)))) as priced_ok,
    coalesce(el.can_quote, false) as quote_ok, coalesce(el.can_list, false) as can_list, coalesce(el.identity_blocked, false) as identity_blocked
  from skus k
  left join dpg_catalog.price pr on pr.sku_id = k.sku_id and pr.status = 'valid'
  left join dpg_catalog.voucher vo on vo.sku_id = k.sku_id
  left join dpg_catalog.sku_eligibility el on el.sku_id = k.sku_id
),
card_media as (
  select m.product_id,
    count(distinct coalesce(m.sha256, m.url)) filter (where m.status = 'selected' and coalesce(m.kind, 'photo') in ('photo', 'detail')) as useful_images, -- gallery photos only: the hero cut-out and its derivative are the hero gate, technical drawings are tracked apart
    0 as unused_hero
  from (select m2.product_id, m2.url, m2.sha256, m2.status, m2.kind, m2.hero_grade from dpg_catalog.media m2 where m2.product_id is not null
        union all select s.product_id, m3.url, m3.sha256, m3.status, m3.kind, m3.hero_grade from dpg_catalog.media m3 join dpg_catalog.sku s on s.id = m3.sku_id) m
  group by m.product_id
),
-- a hero is the SELECTED 4:5 listing derivative of grade A, B or C (temporary grade D never counts); every exact option of the Card needs its own, or the Card carries one
sku_hero as (
  select k.sku_id, k.product_id, exists (select 1 from dpg_catalog.media m where m.status = 'selected' and m.kind = 'listing_derivative' and m.hero_grade in ('A', 'B', 'C') and (m.sku_id = k.sku_id or m.product_id = k.product_id)) as has_hero
  from skus k
),
gates as (
  select c.product_id, c.brand, c.type48,
    (c.type48 is not null and c.display_name is not null and exists (select 1 from skus k where k.product_id = c.product_id)
      and not exists (select 1 from sku_commerce x where x.product_id = c.product_id and x.identity_blocked)) as g_identity,
    (exists (select 1 from skus k where k.product_id = c.product_id)
      and not exists (select 1 from sku_values v where v.product_id = c.product_id and v.essential_ok < v.essential_total)) as g_values,
    exists (select 1 from dpg_catalog.content t where t.product_id = c.product_id and t.status = 'approved') as g_content,
    (exists (select 1 from skus k where k.product_id = c.product_id)
      and not exists (select 1 from sku_hero h where h.product_id = c.product_id and not h.has_hero)
      and coalesce(cm.useful_images, 0) >= 3) as g_media,
    (exists (select 1 from skus k where k.product_id = c.product_id)
      and not exists (select 1 from sku_commerce x where x.product_id = c.product_id and not (x.priced_ok or x.quote_ok))) as g_commerce,
    (exists (select 1 from skus k where k.product_id = c.product_id)
      and not exists (select 1 from sku_commerce x where x.product_id = c.product_id and not x.can_list)) as g_publish
  from cards c left join card_media cm on cm.product_id = c.product_id
)
select brand, split_part(coalesce(type48, 'none'), '.', 1) as grp,
  count(*)::int as cards,
  count(*) filter (where g_identity)::int as identity, count(*) filter (where g_values)::int as "values", count(*) filter (where g_content)::int as content,
  count(*) filter (where g_media)::int as media, count(*) filter (where g_commerce)::int as commerce, count(*) filter (where g_publish)::int as publish,
  count(*) filter (where g_identity and g_values and g_content and g_media and g_commerce and g_publish)::int as complete,
  count(*) filter (where g_identity and g_values and g_commerce and g_publish)::int as technical_ready
from gates group by 1, 2 order by 1, 2`

/** Sum a per-brand/group result into per-brand totals and an overall total. */
export function summariseCompleteness(rows) {
  const zero = () => ({ cards: 0, identity: 0, values: 0, content: 0, media: 0, commerce: 0, publish: 0, complete: 0, technical_ready: 0 })
  const brands = {}
  const total = zero()
  for (const r of rows) for (const k of Object.keys(total)) { brands[r.brand] ??= zero(); brands[r.brand][k] += Number(r[k]); total[k] += Number(r[k]) }
  return { brands, total }
}

// The Owner's targets on the frozen baseline: strictly more than 70% of the primary Cards complete in EACH brand.
export const TARGETS = Object.freeze({ TOTO: { cards: 901, needed: 631 }, INAX: { cards: 394, needed: 276 } })

/** Essential-attribute coverage per brand and attribute over the frozen cohort's SKUs, and the SKU-level "every essential satisfied" rate. */
export const ESSENTIAL_COVERAGE_SQL = `
with c as (select s.id as sku_id, s.brand, p.type48 from dpg_catalog.sku s join dpg_catalog.product p on p.id = s.product_id
           where p.kind in ('item', 'set') and p.type48 is distinct from 'OUT_OF_SCOPE_KITCHEN'),
req as (select c.sku_id, c.brand, r.attribute_key from c join dpg_catalog.attribute_required r on r.type48 = c.type48 and r.requirement = 'essential' and r.scope = 'sku'),
chk as (select q.sku_id, q.brand, q.attribute_key, v.state,
          (v.state = 'known' or (v.state = 'unknown' and v.evidence ->> 'not_applicable' = 'true')) as ok
        from req q left join dpg_catalog.attribute_effective v on v.sku_id = q.sku_id and v.attribute_key = q.attribute_key)
select brand, attribute_key, count(*)::int as required, count(*) filter (where ok)::int as satisfied, count(*) filter (where state = 'conflict')::int as conflict
from chk group by 1, 2 order by 1, 2`
export const SKU_ESSENTIAL_SQL = `
with c as (select s.id as sku_id, s.brand, p.type48 from dpg_catalog.sku s join dpg_catalog.product p on p.id = s.product_id
           where p.kind in ('item', 'set') and p.type48 is distinct from 'OUT_OF_SCOPE_KITCHEN'),
req as (select c.sku_id, c.brand, r.attribute_key from c join dpg_catalog.attribute_required r on r.type48 = c.type48 and r.requirement = 'essential' and r.scope = 'sku'),
chk as (select q.sku_id, q.brand, bool_and(coalesce(v.state = 'known' or (v.state = 'unknown' and v.evidence ->> 'not_applicable' = 'true'), false)) as all_ok
        from req q left join dpg_catalog.attribute_effective v on v.sku_id = q.sku_id and v.attribute_key = q.attribute_key group by 1, 2)
select brand, count(*)::int as skus_with_essentials, count(*) filter (where all_ok)::int as skus_all_essentials_known from chk group by 1 order by 1`
