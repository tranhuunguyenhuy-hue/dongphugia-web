-- M1.1 step 2 (TEST only, #618): eligibility and readiness views for Admin, three public read-only contract views. Views and grants only: no table, no data, no function, no change outside dpg_catalog.
-- 1) fail closed INSIDE this transaction: the precheck is re-evaluated atomically; false => division by zero => nothing persists
select 1 / (select case when q.ok then 1 else 0 end from (
select (select count(*) = 1 from dpg_control.target_contract)
  and (case when to_regclass('dpg_release.step_ledger') is null then false else coalesce(((xpath('/row/c/text()', query_to_xml('select count(*) as c from dpg_release.step_ledger where plan_id = ''test-ca-m1-catalogue'' and step_id = ''create-catalogue'' and status = ''applied''', false, true, '')))[1]::text::bigint) = 1, false) end)
  and (select t.environment in ('preview_synthetic', 'ci_synthetic') and t.production_data_allowed is false and t.production_writes_allowed is false and t.hard_database_ceiling_bytes is not null and t.hard_database_ceiling_bytes > 0 from dpg_control.target_contract t limit 1)
  and (select count(*) = 13 from pg_class c where c.relnamespace = to_regnamespace('dpg_catalog') and c.relkind = 'r')
  and not exists (select 1 from pg_class c where c.relnamespace = to_regnamespace('dpg_catalog') and c.relkind in ('v', 'm', 'p', 'f'))
  and not exists (select 1 from pg_proc p where p.pronamespace = to_regnamespace('dpg_catalog'))
  and exists (select 1 from pg_roles r where r.rolname = 'dpg_catalog_ro') and exists (select 1 from pg_roles r where r.rolname = 'dpg_catalog_rw') as ok
) q);
-- 2) DDL
-- M1-DDL-BEGIN
-- Data readiness per exact sku (minimum viable product data, CA-D05): identity, type, name, a real photo, specs, essential facts, price.
create view dpg_catalog.sku_readiness as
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

-- Eligibility per exact sku (CA-D05 rule-based, CA-D12 controlled exception). An exception never bypasses an identity block and never claims manufacturer verification.
create view dpg_catalog.sku_eligibility as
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

-- Public read contract 1: one row per listable exact option (same-option filter, count and price are evaluated on this row).
create view dpg_catalog.public_option with (security_barrier = true) as
select e.sku_id, e.product_id, e.brand, e.market, e.mfr_code, e.option_label, e.is_option, e.product_key, e.type48,
       coalesce(p.display_name, p.official_title) as name, p.official_title,
       pr.price, pr.list_price, pr.sale_price, pr.basis as price_basis, (pr.sku_id is not null) as priced,
       e.can_buy, e.can_quote, e.can_index, e.via_exception, img.url as image_url
from dpg_catalog.sku_eligibility e
join dpg_catalog.product p on p.id = e.product_id
left join dpg_catalog.price pr on pr.sku_id = e.sku_id and pr.status = 'valid'
left join lateral (
  select m.url from dpg_catalog.media m
  where m.status <> 'excluded' and m.role in ('photo', 'option') and (m.sku_id = e.sku_id or (m.product_id = e.product_id and m.sku_id is null))
  order by (m.status = 'selected') desc, (m.sku_id is not null) desc, (m.source = 'manufacturer_site') desc, m.id
  limit 1
) img on true
where e.can_list;

-- Public read contract 2: one Listing Card per manufacturer item (CA-D10) with its listable options.
create view dpg_catalog.public_card with (security_barrier = true) as
select o.product_id, o.brand, o.market, o.product_key, o.name, o.official_title, o.type48,
       count(*)::int as option_count, (count(*) filter (where o.priced))::int as priced_option_count,
       min(o.price) as price_min, max(o.price) as price_max,
       bool_or(o.can_buy) as can_buy, bool_or(o.can_quote) as can_quote, bool_or(o.can_index) as can_index,
       (array_agg(o.image_url order by o.is_option, o.sku_id) filter (where o.image_url is not null))[1] as image_url
from dpg_catalog.public_option o
group by o.product_id, o.brand, o.market, o.product_key, o.name, o.official_title, o.type48;

-- Public read contract 3: exact-code search. A code resolves to exactly one listable option; quarantined codes do not exist here.
create view dpg_catalog.public_code_lookup with (security_barrier = true) as
select k.brand, k.market, k.code_key, k.raw_code, k.role as code_role, o.sku_id, o.product_id, o.mfr_code, o.option_label, o.name, o.price, o.priced, o.can_buy, o.can_quote
from dpg_catalog.code k
join dpg_catalog.public_option o on o.sku_id = k.sku_id;

grant select on dpg_catalog.sku_readiness, dpg_catalog.sku_eligibility to dpg_catalog_rw;
grant select on dpg_catalog.public_option, dpg_catalog.public_card, dpg_catalog.public_code_lookup to dpg_catalog_rw, dpg_catalog_ro;
-- M1-DDL-END
-- 3) nothing outside dpg_catalog changed in this transaction: the baseline recorded in step 1 still matches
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
