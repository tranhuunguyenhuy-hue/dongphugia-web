-- Restores the M1 sku_readiness definition exactly (specs/dimensions and essentials back inside data_ready). create or replace: dependent views and grants stay. Nothing else changes; never DROP SCHEMA CASCADE.
do $rb$
begin
  if (select count(*) from regexp_matches(pg_get_viewdef('dpg_catalog.sku_readiness'::regclass), 's\.specs', 'g')) <> 1 then raise exception 'M2_D07_ROLLBACK_NOTHING_TO_RESTORE'; end if;
end
$rb$;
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
        and coalesce(p.display_name, p.official_title) is not null and md.media_any
        and (s.specs <> '[]'::jsonb or s.dimensions is not null)
        and (cardinality(s.essential_missing) = 0 or s.essential_missing <@ s.essential_from_dpg)) as data_ready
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
