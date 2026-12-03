-- Foundation step 1 (TEST only, #618): unique exact option code and the delivery-aware public read contract.
-- 1) fail closed INSIDE this transaction: the precheck is re-evaluated atomically; false => division by zero => nothing persists
select 1 / (select case when q.ok then 1 else 0 end from (
select (select count(*) = 1 from dpg_control.target_contract)
  and (case when to_regclass('dpg_release.step_ledger') is null then false else coalesce(((xpath('/row/c/text()', query_to_xml('select count(*) as c from dpg_release.step_ledger where plan_id = ''test-ca-m1-catalogue'' and step_id = ''create-catalogue'' and status = ''applied''', false, true, '')))[1]::text::bigint) = 1, false) end)
  and (case when to_regclass('dpg_release.step_ledger') is null then false else coalesce(((xpath('/row/c/text()', query_to_xml('select count(*) as c from dpg_release.step_ledger where plan_id = ''test-ca-m1-catalogue'' and step_id = ''create-contracts'' and status = ''applied''', false, true, '')))[1]::text::bigint) = 1, false) end)
  and (select t.environment in ('preview_synthetic', 'ci_synthetic') and t.production_data_allowed is false and t.production_writes_allowed is false and t.hard_database_ceiling_bytes is not null and t.hard_database_ceiling_bytes > 0 from dpg_control.target_contract t limit 1)
  and (case when to_regclass('dpg_release.step_ledger') is null then false else coalesce(((xpath('/row/c/text()', query_to_xml('select count(*) as c from dpg_release.step_ledger where plan_id = ''test-ca-m1-admin'' and step_id = ''create-stage'' and status = ''applied''', false, true, '')))[1]::text::bigint) = 1, false) end)
  and (case when to_regclass('dpg_release.step_ledger') is null then false else coalesce(((xpath('/row/c/text()', query_to_xml('select count(*) as c from dpg_release.step_ledger where plan_id = ''test-ca-m1-admin'' and step_id = ''grant-admin-set'' and status = ''applied''', false, true, '')))[1]::text::bigint) = 1, false) end)
  and (case when to_regclass('dpg_release.step_ledger') is null then false else coalesce(((xpath('/row/c/text()', query_to_xml('select count(*) as c from dpg_release.step_ledger where plan_id = ''test-ca-m2-foundation'' and step_id = ''create-tables'' and status = ''applied''', false, true, '')))[1]::text::bigint) = 1, false) end)
  and (case when to_regclass('dpg_release.step_ledger') is null then false else coalesce(((xpath('/row/c/text()', query_to_xml('select count(*) as c from dpg_release.step_ledger where plan_id = ''test-ca-m2-foundation'' and step_id = ''create-views'' and status = ''applied''', false, true, '')))[1]::text::bigint) = 1, false) end)
  and (case when to_regclass('dpg_release.step_ledger') is null then false else coalesce(((xpath('/row/c/text()', query_to_xml('select count(*) as c from dpg_release.step_ledger where plan_id = ''test-ca-m2-commercial'' and step_id = ''commercial-history'' and status = ''applied''', false, true, '')))[1]::text::bigint) = 1, false) end)
  and (select count(*) = 25 from pg_class c where c.relnamespace = to_regnamespace('dpg_catalog') and c.relkind = 'r')
  and to_regclass('dpg_catalog.sku_brand_market_code_uq') is null
  and (case when to_regclass('dpg_catalog.sku') is null then false else (xpath('/row/n/text()', query_to_xml('select count(*) as n from (select 1 from dpg_catalog.sku group by brand, market, mfr_code having count(*) > 1) d', false, true, '')))[1]::text::int = 0 end)
  and pg_database_size(current_database()) + 20 * 1048576 <= least(350 * 1048576, (select t.hard_database_ceiling_bytes from dpg_control.target_contract t limit 1)) as ok
) q);
-- M1-DDL-BEGIN
-- Project CA Foundation (TEST only, #618). 1) The exact option code is unique per brand and market: the identity rule the importer enforced in code only, and the conflict target of the item upsert.
create unique index sku_brand_market_code_uq on dpg_catalog.sku (brand, market, mfr_code);

-- 2) Public read contract, delivery-aware. An image is a CUSTOMER image only when it is deliverable: a verified object of the isolated Bunny zone (storage_ref 'bunny:<zone>:<key>', URL derived from the zone host)
-- or a live DPG CDN image. An archive reference, a third-party origin (hotlink) or an unverified object is never returned; the option then reports image_state 'missing'. Provenance stays in dpg_catalog.media.
create or replace view dpg_catalog.public_option with (security_barrier = true) as
select e.sku_id, e.product_id, e.brand, e.market, e.mfr_code, e.option_label, e.is_option, e.product_key, e.type48,
       coalesce(p.display_name, p.official_title) as name, p.official_title,
       pr.price, pr.list_price, pr.sale_price, pr.basis as price_basis, (pr.sku_id is not null) as priced,
       e.can_buy, e.can_quote, e.can_index, e.via_exception, img.url as image_url, coalesce(img.state, 'missing') as image_state
from dpg_catalog.sku_eligibility e
join dpg_catalog.product p on p.id = e.product_id
left join dpg_catalog.price pr on pr.sku_id = e.sku_id and pr.status = 'valid'
left join lateral (
  select d.url, d.state from (
    select m.id, m.status, m.kind, m.hero_grade, m.sku_id, m.source,
           case when m.storage_ref like 'bunny:dpg-media-staging:%' and m.verified then 'https://dpg-media-staging.b-cdn.net/' || substr(m.storage_ref, length('bunny:dpg-media-staging:') + 1)
                when m.url like 'https://dpg-products.b-cdn.net/%' then m.url end as url,
           case when m.storage_ref like 'bunny:dpg-media-staging:%' and m.verified then 'delivered'
                when m.url like 'https://dpg-products.b-cdn.net/%' then 'live_cdn' end as state
    from dpg_catalog.media m
    where m.status in ('selected', 'candidate') and m.role in ('photo', 'option') and coalesce(m.kind, 'photo') in ('photo', 'detail', 'listing_derivative')
      and (m.sku_id = e.sku_id or (m.product_id = e.product_id and m.sku_id is null))
  ) d
  where d.url is not null and (d.status = 'selected' or d.state = 'live_cdn')
  order by (d.status = 'selected') desc, (d.kind = 'listing_derivative' and d.hero_grade is not null) desc, (d.sku_id is not null) desc, (d.source = 'manufacturer_site') desc, d.id
  limit 1
) img on true
where e.can_list;

-- The Card image is the image of a REAL listable option (image_sku_id): a delivered hero first, then the cheapest priced option, so the image and "from price" describe the same orderable SKU.
create or replace view dpg_catalog.public_card with (security_barrier = true) as
select o.product_id, o.brand, o.market, o.product_key, o.name, o.official_title, o.type48,
       count(*)::int as option_count, (count(*) filter (where o.priced))::int as priced_option_count,
       min(o.price) as price_min, max(o.price) as price_max,
       bool_or(o.can_buy) as can_buy, bool_or(o.can_quote) as can_quote, bool_or(o.can_index) as can_index,
       (array_agg(o.image_url order by (o.image_state = 'delivered') desc, o.price asc nulls last, o.is_option, o.sku_id) filter (where o.image_url is not null))[1] as image_url,
       coalesce((array_agg(o.image_state order by (o.image_state = 'delivered') desc, o.price asc nulls last, o.is_option, o.sku_id) filter (where o.image_url is not null))[1], 'missing') as image_state,
       (array_agg(o.sku_id order by (o.image_state = 'delivered') desc, o.price asc nulls last, o.is_option, o.sku_id) filter (where o.image_url is not null))[1] as image_sku_id
from dpg_catalog.public_option o
group by o.product_id, o.brand, o.market, o.product_key, o.name, o.official_title, o.type48;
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
