create or replace view dpg_catalog.sku_eligibility as
select r.sku_id, r.product_id, r.brand, r.market, r.mfr_code, r.option_label, r.is_option, r.product_key, r.type48, r.kind, r.lifecycle, r.status,
       r.data_ready, r.priced, ib.identity_blocked, ex.permits as exception_permits,
       (not ib.identity_blocked and (r.data_ready or 'list' = any (ex.permits))) as can_list,
       (not ib.identity_blocked and (r.data_ready or 'index' = any (ex.permits))) as can_index,
       (not ib.identity_blocked and (r.data_ready or 'list' = any (ex.permits)) and (r.data_ready or 'buy' = any (ex.permits)) and r.priced) as can_buy,
       (not ib.identity_blocked and (r.data_ready or 'list' = any (ex.permits)) and (r.data_ready or 'quote' = any (ex.permits))) as can_quote,
       (not ib.identity_blocked and not r.data_ready and cardinality(ex.permits) > 0) as via_exception
from dpg_catalog.sku_readiness r
cross join lateral (select (r.status <> 'active' or r.kind = 'kitchen_out_of_scope' or r.lifecycle = 'archived') as identity_blocked) ib
cross join lateral (
  select coalesce(array_agg(distinct x.permit), '{}'::text[]) as permits
  from dpg_catalog.eligibility_exception e cross join lateral unnest(e.permits) as x(permit)
  where e.sku_id = r.sku_id and e.status = 'active'
) ex;
