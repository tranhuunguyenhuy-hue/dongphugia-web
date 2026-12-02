-- Restrictive rollback: refuses while any new table holds rows or any media row uses the new columns. Never DROP SCHEMA CASCADE.
do $rb$
declare t text;
begin
  if to_regclass('dpg_catalog.attribute_def') is null then raise exception 'M2_FOUNDATION_ROLLBACK_NOTHING_TO_REMOVE'; end if;
  foreach t in array array['attribute_def', 'attribute_applicability', 'attribute_value', 'content', 'series', 'product_series', 'relation', 'voucher', 'patch', 'patch_row'] loop
    if (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from dpg_catalog.%I', t), false, true, '')))[1]::text::bigint > 0 then
      raise exception 'M2_FOUNDATION_ROLLBACK_REFUSED_TABLE_NOT_EMPTY:%', t;
    end if;
  end loop;
  if exists (select 1 from dpg_catalog.media where kind is not null or hero_grade is not null or derivative_of is not null or sha256 is not null or width is not null or height is not null or bytes is not null or has_alpha is not null or aspect is not null or storage_ref is not null or verified or batch_id is not null) then
    raise exception 'M2_FOUNDATION_ROLLBACK_REFUSED_MEDIA_METADATA_IN_USE';
  end if;
end
$rb$;
alter table dpg_catalog.media drop constraint media_hero_grade_kind, drop column batch_id, drop column verified, drop column storage_ref, drop column aspect, drop column has_alpha, drop column bytes, drop column height, drop column width, drop column sha256, drop column derivative_of, drop column hero_grade, drop column kind;
drop table dpg_catalog.patch_row, dpg_catalog.patch, dpg_catalog.voucher, dpg_catalog.relation, dpg_catalog.product_series, dpg_catalog.series, dpg_catalog.content, dpg_catalog.attribute_value, dpg_catalog.attribute_applicability, dpg_catalog.attribute_def;
