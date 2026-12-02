-- M2.1 step 1 (TEST only, #618): attribute contract, content, series and relations, voucher, media metadata and the patch staging area.
-- 1) fail closed INSIDE this transaction: the precheck is re-evaluated atomically; false => division by zero => nothing persists
select 1 / (select case when q.ok then 1 else 0 end from (
select (select count(*) = 1 from dpg_control.target_contract)
  and (case when to_regclass('dpg_release.step_ledger') is null then false else coalesce(((xpath('/row/c/text()', query_to_xml('select count(*) as c from dpg_release.step_ledger where plan_id = ''test-ca-m1-catalogue'' and step_id = ''create-catalogue'' and status = ''applied''', false, true, '')))[1]::text::bigint) = 1, false) end)
  and (case when to_regclass('dpg_release.step_ledger') is null then false else coalesce(((xpath('/row/c/text()', query_to_xml('select count(*) as c from dpg_release.step_ledger where plan_id = ''test-ca-m1-catalogue'' and step_id = ''create-contracts'' and status = ''applied''', false, true, '')))[1]::text::bigint) = 1, false) end)
  and (select t.environment in ('preview_synthetic', 'ci_synthetic') and t.production_data_allowed is false and t.production_writes_allowed is false and t.hard_database_ceiling_bytes is not null and t.hard_database_ceiling_bytes > 0 from dpg_control.target_contract t limit 1)
  and (case when to_regclass('dpg_release.step_ledger') is null then false else coalesce(((xpath('/row/c/text()', query_to_xml('select count(*) as c from dpg_release.step_ledger where plan_id = ''test-ca-m1-admin'' and step_id = ''create-stage'' and status = ''applied''', false, true, '')))[1]::text::bigint) = 1, false) end)
  and (case when to_regclass('dpg_release.step_ledger') is null then false else coalesce(((xpath('/row/c/text()', query_to_xml('select count(*) as c from dpg_release.step_ledger where plan_id = ''test-ca-m1-admin'' and step_id = ''grant-admin-set'' and status = ''applied''', false, true, '')))[1]::text::bigint) = 1, false) end)
  and (select count(*) = 14 from pg_class c where c.relnamespace = to_regnamespace('dpg_catalog') and c.relkind = 'r')
  and not exists (select 1 from pg_class c where c.relnamespace = to_regnamespace('dpg_catalog') and c.relname in ('attribute_def', 'attribute_applicability', 'attribute_value', 'content', 'series', 'product_series', 'relation', 'voucher', 'patch', 'patch_row'))
  and not exists (select 1 from information_schema.columns c where c.table_schema = 'dpg_catalog' and c.table_name = 'media' and c.column_name in ('kind', 'hero_grade', 'derivative_of', 'sha256', 'width', 'height', 'bytes', 'has_alpha', 'aspect', 'storage_ref', 'verified', 'batch_id'))
  and pg_database_size(current_database()) + 20 * 1048576 <= least(350 * 1048576, (select t.hard_database_ceiling_bytes from dpg_control.target_contract t limit 1)) as ok
) q);
-- M1-DDL-BEGIN
-- Project CA M2.1 (TEST only): typed attribute contract, edited content, series and relations, voucher, media metadata and the patch staging area.
-- Every new table has RLS and the single rw_all policy; no routine is added (the set-based engine is SQL run by the engineering lane).
create table dpg_catalog.attribute_def (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,47}$'),
  label_vi text not null check (length(label_vi) between 1 and 120),
  scope text not null check (scope in ('card', 'sku')),
  value_type text not null check (value_type in ('text', 'number', 'boolean', 'enum', 'dimensions', 'range')),
  unit text check (unit is null or length(unit) between 1 and 16),
  enum_values jsonb check (enum_values is null or jsonb_typeof(enum_values) = 'array'),
  filterable boolean not null default false,
  display_order integer not null default 100,
  note text,
  created_at timestamptz not null default now(),
  check (value_type <> 'enum' or enum_values is not null)
);
create table dpg_catalog.attribute_applicability (
  type48 text not null check (type48 ~ '^T[0-9]{2}(\.[0-9]{2})?$'),
  attribute_key text not null references dpg_catalog.attribute_def (key),
  requirement text not null check (requirement in ('essential', 'display', 'optional')),
  primary key (type48, attribute_key)
);
create table dpg_catalog.attribute_value (
  id bigserial primary key,
  sku_id bigint references dpg_catalog.sku (id),
  product_id bigint references dpg_catalog.product (id),
  attribute_key text not null references dpg_catalog.attribute_def (key),
  source text not null check (source in ('official_pdf', 'official_page', 'editorial_verified', 'dpg_legacy')),
  state text not null default 'known' check (state in ('known', 'unknown', 'conflict')),
  value_text text,
  value_num numeric,
  value_unit text,
  value_json jsonb,
  raw_text text,
  evidence jsonb not null default '{}'::jsonb check (jsonb_typeof(evidence) = 'object'),
  batch_id bigint references dpg_catalog.import_batch (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((sku_id is null) <> (product_id is null)),
  check (state <> 'known' or value_text is not null or value_num is not null or value_json is not null),
  check (value_num is null or value_unit is not null or value_text is not null or true)
);
create unique index attribute_value_sku_uq on dpg_catalog.attribute_value (sku_id, attribute_key, source) where sku_id is not null;
create unique index attribute_value_product_uq on dpg_catalog.attribute_value (product_id, attribute_key, source) where product_id is not null;
create table dpg_catalog.content (
  id bigserial primary key,
  product_id bigint not null references dpg_catalog.product (id),
  locale text not null default 'vi' check (locale = 'vi'),
  title text check (title is null or length(title) between 8 and 160),
  short_description text check (short_description is null or length(short_description) between 20 and 400),
  long_description text check (long_description is null or length(long_description) between 80 and 4000),
  highlights jsonb check (highlights is null or (jsonb_typeof(highlights) = 'array' and jsonb_array_length(highlights) between 1 and 8)),
  selection_guide text check (selection_guide is null or length(selection_guide) <= 1500),
  install_guide text check (install_guide is null or length(install_guide) <= 1500),
  seo_title text check (seo_title is null or length(seo_title) between 10 and 70),
  seo_description text check (seo_description is null or length(seo_description) between 50 and 170),
  image_alt jsonb check (image_alt is null or jsonb_typeof(image_alt) = 'object'),
  status text not null default 'draft' check (status in ('draft', 'approved', 'rejected')),
  authored_by text not null check (authored_by in ('codex', 'claude', 'dpg_legacy')),
  evidence jsonb not null default '{}'::jsonb check (jsonb_typeof(evidence) = 'object'),
  batch_id bigint references dpg_catalog.import_batch (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (product_id, locale),
  check (status <> 'approved' or (title is not null and short_description is not null and long_description is not null and seo_title is not null and seo_description is not null))
);
create table dpg_catalog.series (
  id bigserial primary key,
  brand text not null check (brand in ('TOTO', 'INAX')),
  name text not null check (length(name) between 1 and 120),
  official boolean not null default true,
  evidence jsonb not null default '{}'::jsonb check (jsonb_typeof(evidence) = 'object'),
  created_at timestamptz not null default now(),
  unique (brand, name)
);
create table dpg_catalog.product_series (
  product_id bigint not null references dpg_catalog.product (id),
  series_id bigint not null references dpg_catalog.series (id),
  primary key (product_id, series_id)
);
create table dpg_catalog.relation (
  id bigserial primary key,
  kind text not null check (kind in ('compatible_with', 'configuration_of', 'part_of', 'paired_with', 'replaces')),
  from_sku_id bigint references dpg_catalog.sku (id),
  from_product_id bigint references dpg_catalog.product (id),
  to_sku_id bigint references dpg_catalog.sku (id),
  to_product_id bigint references dpg_catalog.product (id),
  state text not null default 'candidate' check (state in ('verified', 'candidate')),
  evidence jsonb not null default '{}'::jsonb check (jsonb_typeof(evidence) = 'object'),
  batch_id bigint references dpg_catalog.import_batch (id),
  created_at timestamptz not null default now(),
  check ((from_sku_id is null) <> (from_product_id is null)),
  check ((to_sku_id is null) <> (to_product_id is null)),
  check (state <> 'verified' or evidence <> '{}'::jsonb)
);
create unique index relation_uq on dpg_catalog.relation (kind, coalesce(from_sku_id, 0), coalesce(from_product_id, 0), coalesce(to_sku_id, 0), coalesce(to_product_id, 0));
create table dpg_catalog.voucher (
  id bigserial primary key,
  sku_id bigint not null unique references dpg_catalog.sku (id),
  amount_vnd bigint not null check (amount_vnd > 0),
  state text not null check (state in ('valid', 'held', 'conflict')),
  reason text,
  stacking text not null default 'single_use' check (stacking = 'single_use'),
  applies_to text not null default 'retail_cart' check (applies_to = 'retail_cart'),
  conditions text,
  source text not null check (source = 'dpg_legacy'),
  legacy_product_id integer,
  price_status text,
  as_of timestamptz,
  batch_id bigint references dpg_catalog.import_batch (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (state = 'valid' or reason is not null)
);
create table dpg_catalog.patch (
  id bigserial primary key,
  kind text not null check (kind in ('attribute_def', 'attribute_applicability', 'attribute_value', 'content', 'voucher', 'series', 'relation', 'media_meta')),
  producer text not null check (producer in ('claude', 'codex')),
  manifest_sha256 text not null unique check (manifest_sha256 ~ '^[0-9a-f]{64}$'),
  version text not null check (length(version) between 1 and 64),
  label text not null check (length(label) between 1 and 160),
  status text not null default 'staged' check (status in ('staged', 'applied', 'rejected', 'rolled_back')),
  row_count integer not null default 0 check (row_count >= 0),
  applied_batch_id bigint references dpg_catalog.import_batch (id),
  result jsonb,
  created_at timestamptz not null default now(),
  applied_at timestamptz
);
create table dpg_catalog.patch_row (
  patch_id bigint not null references dpg_catalog.patch (id) on delete cascade,
  seq integer not null check (seq >= 0),
  key jsonb not null check (jsonb_typeof(key) = 'object'),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  primary key (patch_id, seq)
);
alter table dpg_catalog.media
  add column kind text check (kind in ('photo', 'detail', 'technical_drawing', 'hero_master', 'listing_derivative')),
  add column hero_grade text check (hero_grade in ('A', 'B', 'C')),
  add column derivative_of bigint references dpg_catalog.media (id),
  add column sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
  add column width integer check (width > 0),
  add column height integer check (height > 0),
  add column bytes bigint check (bytes > 0),
  add column has_alpha boolean,
  add column aspect text check (aspect in ('4:5', '4:3', '1:1')),
  add column storage_ref text,
  add column verified boolean not null default false,
  add column batch_id bigint references dpg_catalog.import_batch (id),
  add constraint media_hero_grade_kind check (hero_grade is null or kind in ('hero_master', 'listing_derivative'));
alter table dpg_catalog.attribute_def enable row level security;
alter table dpg_catalog.attribute_applicability enable row level security;
alter table dpg_catalog.attribute_value enable row level security;
alter table dpg_catalog.content enable row level security;
alter table dpg_catalog.series enable row level security;
alter table dpg_catalog.product_series enable row level security;
alter table dpg_catalog.relation enable row level security;
alter table dpg_catalog.voucher enable row level security;
alter table dpg_catalog.patch enable row level security;
alter table dpg_catalog.patch_row enable row level security;
create policy rw_all on dpg_catalog.attribute_def as permissive for all to dpg_catalog_rw using (true) with check (true);
create policy rw_all on dpg_catalog.attribute_applicability as permissive for all to dpg_catalog_rw using (true) with check (true);
create policy rw_all on dpg_catalog.attribute_value as permissive for all to dpg_catalog_rw using (true) with check (true);
create policy rw_all on dpg_catalog.content as permissive for all to dpg_catalog_rw using (true) with check (true);
create policy rw_all on dpg_catalog.series as permissive for all to dpg_catalog_rw using (true) with check (true);
create policy rw_all on dpg_catalog.product_series as permissive for all to dpg_catalog_rw using (true) with check (true);
create policy rw_all on dpg_catalog.relation as permissive for all to dpg_catalog_rw using (true) with check (true);
create policy rw_all on dpg_catalog.voucher as permissive for all to dpg_catalog_rw using (true) with check (true);
create policy rw_all on dpg_catalog.patch as permissive for all to dpg_catalog_rw using (true) with check (true);
create policy rw_all on dpg_catalog.patch_row as permissive for all to dpg_catalog_rw using (true) with check (true);
grant select, insert, update, delete on dpg_catalog.attribute_def, dpg_catalog.attribute_applicability, dpg_catalog.attribute_value, dpg_catalog.content, dpg_catalog.series, dpg_catalog.product_series, dpg_catalog.relation, dpg_catalog.voucher, dpg_catalog.patch, dpg_catalog.patch_row to dpg_catalog_rw;
grant usage, select, update on sequence dpg_catalog.attribute_value_id_seq, dpg_catalog.content_id_seq, dpg_catalog.series_id_seq, dpg_catalog.relation_id_seq, dpg_catalog.voucher_id_seq, dpg_catalog.patch_id_seq to dpg_catalog_rw;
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
