-- Foundation R3 step 1 (TEST only, #618): D07 correction. Optional specs/dimensions and essentials completeness are not publication/activation blockers.
-- 1) fail closed INSIDE this transaction: the precheck is re-evaluated atomically; false => division by zero => nothing persists
select 1 / (select case when q.ok then 1 else 0 end from (
select (select count(*) = 1 from dpg_control.target_contract)
  and (case when to_regclass('dpg_release.step_ledger') is null then false else coalesce(((xpath('/row/c/text()', query_to_xml('select count(*) as c from dpg_release.step_ledger where plan_id = ''test-ca-m1-catalogue'' and step_id = ''create-catalogue'' and status = ''applied''', false, true, '')))[1]::text::bigint) = 1, false) end)
  and (case when to_regclass('dpg_release.step_ledger') is null then false else coalesce(((xpath('/row/c/text()', query_to_xml('select count(*) as c from dpg_release.step_ledger where plan_id = ''test-ca-m1-catalogue'' and step_id = ''create-contracts'' and status = ''applied''', false, true, '')))[1]::text::bigint) = 1, false) end)
  and (select t.environment in ('preview_synthetic', 'ci_synthetic') and t.production_data_allowed is false and t.production_writes_allowed is false and t.hard_database_ceiling_bytes is not null and t.hard_database_ceiling_bytes > 0 from dpg_control.target_contract t limit 1)
  and (case when to_regclass('dpg_release.step_ledger') is null then false else coalesce(((xpath('/row/c/text()', query_to_xml('select count(*) as c from dpg_release.step_ledger where plan_id = ''test-ca-m2-foundation'' and step_id = ''create-tables'' and status = ''applied''', false, true, '')))[1]::text::bigint) = 1, false) end)
  and (case when to_regclass('dpg_release.step_ledger') is null then false else coalesce(((xpath('/row/c/text()', query_to_xml('select count(*) as c from dpg_release.step_ledger where plan_id = ''test-ca-m2-foundation'' and step_id = ''create-views'' and status = ''applied''', false, true, '')))[1]::text::bigint) = 1, false) end)
  and (case when to_regclass('dpg_release.step_ledger') is null then false else coalesce(((xpath('/row/c/text()', query_to_xml('select count(*) as c from dpg_release.step_ledger where plan_id = ''test-ca-m2-commercial'' and step_id = ''commercial-history'' and status = ''applied''', false, true, '')))[1]::text::bigint) = 1, false) end)
  and (case when to_regclass('dpg_release.step_ledger') is null then false else coalesce(((xpath('/row/c/text()', query_to_xml('select count(*) as c from dpg_release.step_ledger where plan_id = ''test-ca-m2-public-read'' and step_id = ''public-read-and-identity'' and status = ''applied''', false, true, '')))[1]::text::bigint) = 1, false) end)
  and (select count(*) = 25 from pg_class c where c.relnamespace = to_regnamespace('dpg_catalog') and c.relkind = 'r')
  and to_regclass('dpg_catalog.sku_brand_market_code_uq') is not null
  and to_regclass('dpg_catalog.sku_readiness') is not null
  and (select count(*) = 2 from (select 1 from regexp_matches(pg_get_viewdef('dpg_catalog.sku_readiness'::regclass), 's\.specs', 'g')) x)
  and (select count(*) = 4 from (select 1 from regexp_matches(pg_get_viewdef('dpg_catalog.sku_readiness'::regclass), 's\.essential_missing', 'g')) x)
  and pg_database_size(current_database()) + 20 * 1048576 <= least(350 * 1048576, (select t.hard_database_ceiling_bytes from dpg_control.target_contract t limit 1)) as ok
) q);
-- M1-DDL-BEGIN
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
-- M1-DDL-END
-- 3) nothing outside dpg_catalog changed since test-ca-m1-catalogue recorded its baseline in the schema comment
with
fp as (
  select 'schemas' as component, count(*)::int as item_count,
    md5(coalesce(string_agg(n.nspname || ':' || pg_get_userbyid(n.nspowner) || ':' || coalesce(n.nspacl::text, ''), '|' order by n.nspname), '')) as digest
  from pg_namespace n where n.nspname !~ '^(pg_|information_schema$)' and n.nspname <> 'dpg_catalog'
  union all
  select 'relations', count(*)::int,
    md5(coalesce(string_agg(n.nspname || '.' || c.relname || ':' || c.relkind::text || ':' || pg_get_userbyid(c.relowner) || ':' || c.relrowsecurity::text || ':' || c.relforcerowsecurity::text || ':' || coalesce(c.relacl::text, '') || ':' || coalesce(c.reloptions::text, ''), '|' order by n.nspname, c.relname), ''))
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname !~ '^(pg_|information_schema$)' and n.nspname <> 'dpg_catalog' and c.relkind in ('r', 'v', 'm', 'S', 'p', 'f')
  union all
  select 'columns', count(*)::int,
    md5(coalesce(string_agg(n.nspname || '.' || c.relname || '.' || a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text || ':' || a.attidentity::text || ':' || a.attgenerated::text || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), '') || ':' || coalesce(a.attacl::text, ''), '|' order by n.nspname, c.relname, a.attnum), ''))
  from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
  where n.nspname !~ '^(pg_|information_schema$)' and n.nspname <> 'dpg_catalog' and c.relkind in ('r', 'v', 'm', 'p', 'f') and a.attnum > 0 and not a.attisdropped
  union all
  select 'view_definitions', count(*)::int,
    md5(coalesce(string_agg(n.nspname || '.' || c.relname || ':' || md5(pg_get_viewdef(c.oid)), '|' order by n.nspname, c.relname), ''))
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname !~ '^(pg_|information_schema$)' and n.nspname <> 'dpg_catalog' and c.relkind in ('v', 'm')
  union all
  select 'constraints_indexes_triggers', count(*)::int,
    md5(coalesce(string_agg(x.k, '|' order by x.k), ''))
  from (
    select 'con:' || n.nspname || '.' || c.relname || ':' || k.conname || ':' || pg_get_constraintdef(k.oid) as k from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname !~ '^(pg_|information_schema$)' and n.nspname <> 'dpg_catalog'
    union all select 'idx:' || pg_get_indexdef(i.indexrelid) from pg_index i join pg_class c on c.oid = i.indrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname !~ '^(pg_|information_schema$)' and n.nspname <> 'dpg_catalog'
    union all select 'trg:' || t.tgenabled::text || ':' || pg_get_triggerdef(t.oid) from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace where not t.tgisinternal and n.nspname !~ '^(pg_|information_schema$)' and n.nspname <> 'dpg_catalog'
  ) x
  union all
  select 'routines', count(*)::int,
    md5(coalesce(string_agg(n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || '):' || pg_get_userbyid(p.proowner) || ':' || p.prokind::text || ':' || p.prosecdef::text || ':' || coalesce(p.proacl::text, '') || ':' || coalesce(p.proconfig::text, '') || ':' || md5(coalesce(p.prosrc, '')), '|' order by n.nspname, p.proname, pg_get_function_identity_arguments(p.oid)), ''))
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname !~ '^(pg_|information_schema$)' and n.nspname <> 'dpg_catalog'
  union all
  select 'policies', count(*)::int,
    md5(coalesce(string_agg(pol.polrelid::regclass::text || ':' || pol.polname || ':' || pol.polcmd::text || ':' || pol.polpermissive::text || ':' || pol.polroles::text || ':' || coalesce(pg_get_expr(pol.polqual, pol.polrelid), '') || ':' || coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), ''), '|' order by pol.polrelid::regclass::text, pol.polname), ''))
  from pg_policy pol where coalesce((select c.relnamespace <> to_regnamespace('dpg_catalog') from pg_class c where c.oid = pol.polrelid), true)
  union all
  select 'roles', count(*)::int,
    md5(coalesce(string_agg(r.rolname || ':' || r.rolsuper::text || r.rolinherit::text || r.rolcreaterole::text || r.rolcreatedb::text || r.rolcanlogin::text || r.rolreplication::text || r.rolbypassrls::text || ':' || r.rolconnlimit::text || ':' || coalesce(r.rolconfig::text, ''), '|' order by r.rolname), ''))
  from pg_roles r where r.rolname !~ '^dpg_catalog_'
  union all
  select 'memberships', count(*)::int,
    md5(coalesce(string_agg(pg_get_userbyid(m.roleid) || '>' || pg_get_userbyid(m.member) || ':' || m.admin_option::text || ':' || m.inherit_option::text || ':' || m.set_option::text, '|' order by pg_get_userbyid(m.roleid), pg_get_userbyid(m.member)), ''))
  from pg_auth_members m where pg_get_userbyid(m.roleid) !~ '^dpg_catalog_' and pg_get_userbyid(m.member) !~ '^dpg_catalog_'
  union all
  select 'default_acl', count(*)::int,
    md5(coalesce(string_agg(pg_get_userbyid(d.defaclrole) || ':' || d.defaclnamespace::text || ':' || d.defaclobjtype::text || ':' || d.defaclacl::text, '|' order by pg_get_userbyid(d.defaclrole), d.defaclnamespace, d.defaclobjtype), ''))
  from pg_default_acl d
  union all
  select 'extensions_event_triggers', count(*)::int,
    md5(coalesce(string_agg(x.k, '|' order by x.k), ''))
  from (select 'ext:' || e.extname || ':' || e.extversion as k from pg_extension e
        union all select 'evt:' || t.evtname || ':' || t.evtevent || ':' || t.evtenabled::text || ':' || coalesce(t.evttags::text, '') || ':' || t.evtfoid::regproc::text || ':' || md5(coalesce((select p.prosrc from pg_proc p where p.oid = t.evtfoid), '')) from pg_event_trigger t) x
  union all
  select 'database_acl', count(*)::int,
    md5(coalesce(string_agg(coalesce(d.datacl::text, '') || ':' || pg_get_userbyid(d.datdba), '|'), ''))
  from pg_database d where d.datname = current_database()
  union all
  select 'target_contract', count(*)::int,
    md5(coalesce(string_agg(t::text, '|' order by t::text), ''))
  from dpg_control.target_contract t

)
select 1 / (case when obj_description(to_regnamespace('dpg_catalog'), 'pg_namespace') = 'baseline ' || (select string_agg(f.component || ':' || f.item_count::text || ':' || f.digest, ';' order by f.component) from fp f) then 1 else 0 end);
