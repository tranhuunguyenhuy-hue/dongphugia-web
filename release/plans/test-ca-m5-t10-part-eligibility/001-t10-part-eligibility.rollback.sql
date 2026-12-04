-- Restore the reviewed D07 readiness and eligibility definitions.
-- Project CA Foundation R3 (TEST only, #618, Owner-approved correction of D07). Optional specifications, dimensions and the essentials check are completeness signals, NOT per-item publication or activation blockers.
-- data_ready now means exactly: current lifecycle, a listable kind (item/set), a valid type48, a name and a main image (media). Identity, source, price/quote eligibility, exceptions, conflicts and every other gate are untouched:
-- sku_eligibility still blocks a non-active option, an archived item and out-of-scope kitchen; the delivery rule of public_option and the conflict/evidence/legacy gates of the ingest readiness are unchanged.
-- The 22 columns (names, types, order) are identical, so every dependent view and every grant is preserved; specs_any, essentials_ok and essentials_ok_with_dpg stay as informational signals.
create or replace view dpg_catalog.sku_readiness as
select s.id as sku_id, s.product_id, s.brand, s.market, s.mfr_code, s.option_label, s.is_option, s.status,
       p.product_key, p.type48, p.kind, p.lifecycle,
       (p.type48 is not null and p.type48 <> 'OUT_OF_SCOPE_KITCHEN') as type_ok,
       (coalesce(p.display_name, p.official_title) is not null) as name_ok,
       md.media_any, md.media_mfr, md.media_dpg,
       (s.specs <> '[]'::jsonb or s.dimensions is not null) as specs_any,
       (cardinality(s.essential_missing) = 0) as essentials_ok,
       (s.essential_missing <@ s.essential_from_dpg) as essentials_ok_with_dpg,
       (pr.sku_id is not null) as priced,
       (s.status = 'active' and p.lifecycle = 'current' and p.kind in ('item', 'set')
        and p.type48 is not null and p.type48 <> 'OUT_OF_SCOPE_KITCHEN'
        and coalesce(p.display_name, p.official_title) is not null and md.media_any) as data_ready
from dpg_catalog.sku s
join dpg_catalog.product p on p.id = s.product_id
left join dpg_catalog.price pr on pr.sku_id = s.id and pr.status = 'valid'
cross join lateral (
  select coalesce(bool_or(true), false) as media_any,
         coalesce(bool_or(m.source = 'manufacturer_site'), false) as media_mfr,
         coalesce(bool_or(m.source = 'dpg_cdn'), false) as media_dpg
  from dpg_catalog.media m
  where m.status <> 'excluded' and m.role in ('photo', 'option') and (m.sku_id = s.id or (m.product_id = p.id and m.sku_id is null))
) md;

create or replace view dpg_catalog.sku_eligibility as
select r.sku_id, r.product_id, r.brand, r.market, r.mfr_code, r.option_label, r.is_option, r.product_key, r.type48, r.kind, r.lifecycle, r.status,
       r.data_ready, r.priced, ib.identity_blocked, ex.permits as exception_permits,
       (not ib.identity_blocked and (r.data_ready or 'list' = any (ex.permits))) as can_list,
       (not ib.identity_blocked and (r.data_ready or 'index' = any (ex.permits))) as can_index,
       (not ib.identity_blocked and (r.data_ready or 'list' = any (ex.permits)) and (r.data_ready or 'buy' = any (ex.permits)) and r.priced) as can_buy,
       (not ib.identity_blocked and (r.data_ready or 'list' = any (ex.permits)) and (r.data_ready or 'quote' = any (ex.permits))) as can_quote,
       (not ib.identity_blocked and not r.data_ready and cardinality(ex.permits) > 0) as via_exception
from dpg_catalog.sku_readiness r
cross join lateral (select (r.status <> 'active' or r.lifecycle <> 'current' or r.kind not in ('item', 'set')
  or not r.type_ok or not r.name_ok
  or not exists (select 1 from dpg_catalog.product p where p.id = r.product_id and p.source_document_id is not null)
  or exists (select 1 from dpg_catalog.attribute_value v where v.state = 'conflict' and (v.sku_id = r.sku_id or v.product_id = r.product_id))
  or (exists (select 1 from dpg_catalog.legacy_link l where l.sku_id = r.sku_id and l.match = 'review')
      and not exists (select 1 from dpg_catalog.legacy_link l where l.sku_id = r.sku_id and l.match in ('exact', 'adapter_rule')))
  or not exists (select 1 from dpg_catalog.media m where (m.sku_id = r.sku_id or (m.product_id = r.product_id and m.sku_id is null)) and m.status in ('selected', 'candidate')
        and m.role in ('photo', 'option') and coalesce(m.kind, 'photo') in ('photo', 'detail', 'listing_derivative')
        and ((coalesce(m.storage_ref like 'bunny:dpg-media-staging:%' and m.verified, false) and m.status = 'selected') or (not coalesce(m.storage_ref like 'bunny:dpg-media-staging:%' and m.verified, false) and m.url like 'https://dpg-products.b-cdn.net/%')))) as identity_blocked) ib
cross join lateral (
  select coalesce(array_agg(distinct x.permit), '{}'::text[]) as permits
  from dpg_catalog.eligibility_exception e cross join lateral unnest(e.permits) as x(permit)
  where e.sku_id = r.sku_id and e.status = 'active'
) ex;
