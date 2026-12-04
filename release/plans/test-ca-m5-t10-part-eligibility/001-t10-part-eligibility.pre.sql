select (
  (select count(*) = 1 from dpg_control.target_contract t
    where t.environment in ('preview_synthetic', 'ci_synthetic') and t.production_data_allowed is false
      and t.production_writes_allowed is false and t.hard_database_ceiling_bytes > 0)
  and exists (select 1 from dpg_release.step_ledger where plan_id = 'test-ca-m2-d07-readiness' and step_id = 'd07-readiness' and status = 'applied')
  and exists (select 1 from dpg_release.step_ledger where plan_id = 'test-ca-m2-d07-eligibility' and step_id = 'd07-eligibility' and status = 'applied')
  and (select count(*) = 25 from pg_class c where c.relnamespace = to_regnamespace('dpg_catalog') and c.relkind = 'r')
  and (select count(*) = 22 from information_schema.columns where table_schema = 'dpg_catalog' and table_name = 'sku_readiness')
  and exists (select 1 from pg_class c where c.oid = to_regclass('dpg_catalog.sku_readiness') and c.relkind = 'v' and c.relowner = (select oid from pg_roles where rolname = current_user) and c.reloptions is null)
  and exists (select 1 from pg_class c where c.oid = to_regclass('dpg_catalog.sku_eligibility') and c.relkind = 'v' and c.relowner = (select oid from pg_roles where rolname = current_user) and c.reloptions is null)
  and (select count(*) = 3 from pg_class c where c.relnamespace = to_regnamespace('dpg_catalog') and c.relname in ('public_option','public_card','public_code_lookup') and c.relkind = 'v' and c.reloptions::text ilike '%security_barrier=true%')
  and pg_database_size(current_database()) + 20 * 1048576 <= least(350 * 1048576, (select hard_database_ceiling_bytes from dpg_control.target_contract limit 1))
) as ok;
