import { READINESS_SQL } from '../target/patch-engine.mjs'

// TEST-only candidate extraction. Compute D07 readiness through the same query
// used at apply. Return one row per SKU, with all linked IDs to reconcile
// against current legacy canonical observations in the private lane.
export const P0A_CANDIDATE_SQL = `
with held as (
  select r.sku_id, r.product_id, r.product_key, r.brand, r.market, r.mfr_code, r.type48, r.priced
  from dpg_catalog.sku_readiness r
  where r.brand in ('TOTO', 'INAX') and r.market = 'VN' and r.status = 'held'
    and r.lifecycle = 'current' and r.type_ok
), readiness as (
  ${READINESS_SQL.replace('$1::bigint[]', 'array(select sku_id from held)::bigint[]')}
), candidate as (
  select h.*, v.website_status, v.observed_at, v.outcome,
    v.legacy_product_id as observation_legacy_id,
    exists (select 1 from dpg_catalog.public_card c where c.product_id = h.product_id) as already_public_card,
    coalesce(links.ids, array[]::integer[]) as legacy_ids
  from held h
  join readiness r on r.sku_id = h.sku_id::text and cardinality(r.blockers) = 0
  join lateral (
    select pv.* from dpg_catalog.price_version pv where pv.sku_id = h.sku_id
    order by pv.observed_at desc, pv.id desc limit 1
  ) v on true
  left join lateral (
    select array_agg(distinct l.legacy_product_id order by l.legacy_product_id) as ids
    from dpg_catalog.legacy_link l where l.sku_id = h.sku_id and l.match in ('exact', 'adapter_rule')
  ) links on true
  where v.applied and (
    (v.website_status = 'PRICE_VERIFIED' and v.outcome in ('new', 'confirmed') and h.priced)
    or (v.website_status = 'CONTACT_VERIFIED' and v.outcome = 'withdrawn' and not h.priced)
  )
    and not exists (
      select 1 from dpg_catalog.code c join dpg_catalog.code_conflict x
        on x.brand = c.brand and x.market = c.market and x.code_key = c.code_key and x.state = 'open'
      where c.sku_id = h.sku_id
    )
)
select * from candidate order by brand, market, mfr_code
`
