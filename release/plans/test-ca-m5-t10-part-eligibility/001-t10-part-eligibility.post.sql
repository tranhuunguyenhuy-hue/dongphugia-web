select (
  (select count(*) = 1 from dpg_control.target_contract t
    where t.environment in ('preview_synthetic', 'ci_synthetic') and t.production_data_allowed is false
      and t.production_writes_allowed is false and t.hard_database_ceiling_bytes > 0)
  and (select count(*) = 25 from pg_class c where c.relnamespace = to_regnamespace('dpg_catalog') and c.relkind = 'r' and c.relrowsecurity)
  and (select count(*) = 0 from pg_proc p where p.pronamespace = to_regnamespace('dpg_catalog'))
  and (select count(*) = 22 from information_schema.columns where table_schema = 'dpg_catalog' and table_name = 'sku_readiness')
  and (select count(*) = 1 from pg_class c where c.oid = to_regclass('dpg_catalog.sku_readiness') and c.relkind = 'v' and c.relowner = (select oid from pg_roles where rolname = current_user) and c.reloptions is null)
  and (select count(*) = 1 from pg_class c where c.oid = to_regclass('dpg_catalog.sku_eligibility') and c.relkind = 'v' and c.relowner = (select oid from pg_roles where rolname = current_user) and c.reloptions is null)
  and (select count(*) = 3 from pg_class c where c.relnamespace = to_regnamespace('dpg_catalog') and c.relname in ('public_option','public_card','public_code_lookup') and c.relkind = 'v' and c.reloptions::text ilike '%security_barrier=true%')
  and has_table_privilege('dpg_catalog_ro', 'dpg_catalog.public_option', 'SELECT')
  and has_table_privilege('dpg_catalog_ro', 'dpg_catalog.public_card', 'SELECT')
  and has_table_privilege('dpg_catalog_ro', 'dpg_catalog.public_code_lookup', 'SELECT')
  and has_table_privilege('dpg_catalog_rw', 'dpg_catalog.sku_readiness', 'SELECT')
  and not has_table_privilege('dpg_catalog_ro', 'dpg_catalog.sku_readiness', 'SELECT,INSERT,UPDATE,DELETE')
  and exists (select 1 from dpg_catalog.public_option o join dpg_catalog.product p on p.id = o.product_id
    where p.kind = 'part' and p.type48 like 'T10.%' and o.priced and o.can_buy and o.can_quote)
  and exists (select 1 from dpg_catalog.public_option o join dpg_catalog.product p on p.id = o.product_id
    where p.kind = 'part' and p.type48 like 'T10.%' and not o.priced and not o.can_buy and o.can_quote)
  and not exists (
    select 1 from dpg_catalog.sku_eligibility e
    join dpg_catalog.product p on p.id = e.product_id
    where e.kind = 'part' and e.type48 like 'T10.%' and e.can_list and not (
      e.status = 'active' and e.lifecycle = 'current' and e.data_ready
      and p.source_document_id is not null
      and exists (select 1 from dpg_catalog.legacy_link l where l.sku_id = e.sku_id and l.match in ('exact','adapter_rule'))
      and not exists (select 1 from dpg_catalog.attribute_value v where v.state = 'conflict' and (v.sku_id = e.sku_id or v.product_id = e.product_id))
      and not exists (select 1 from dpg_catalog.code_conflict cc where cc.brand = e.brand and cc.market = e.market and cc.state = 'open'
        and (cc.code_key = upper(regexp_replace(e.mfr_code, '[[:space:]]', '', 'g'))
          or exists (select 1 from dpg_catalog.code c where c.sku_id = e.sku_id and c.brand = cc.brand and c.market = cc.market and c.code_key = cc.code_key)))
      and exists (select 1 from dpg_catalog.media m where m.sku_id = e.sku_id and m.status in ('selected','candidate')
        and m.role in ('photo','option') and coalesce(m.kind,'photo') in ('photo','detail','listing_derivative')
        and ((coalesce(m.storage_ref like 'bunny:dpg-media-staging:%' and m.verified,false) and m.status = 'selected')
          or (not coalesce(m.storage_ref like 'bunny:dpg-media-staging:%' and m.verified,false) and m.url like 'https://dpg-products.b-cdn.net/%')))
    )
  )
  and pg_database_size(current_database()) <= (select hard_database_ceiling_bytes from dpg_control.target_contract limit 1)
) as ok;
