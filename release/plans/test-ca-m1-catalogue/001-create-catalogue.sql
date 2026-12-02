-- M1.1 step 1 (TEST only, #618): additive manufacturer-first catalogue namespace dpg_catalog: 13 tables, two NOLOGIN roles, RLS on every table.
-- Non-destructive: creates only dpg_catalog-owned objects; no change to any pre-existing object, no default privilege, no PUBLIC exposure, no login.
-- 1) fail closed INSIDE this transaction: the precheck is re-evaluated atomically; false => division by zero => nothing persists
select 1 / (select case when q.ok then 1 else 0 end from (
select (select count(*) = 1 from dpg_control.target_contract)
  and (select t.environment in ('preview_synthetic', 'ci_synthetic') and t.production_data_allowed is false and t.production_writes_allowed is false and t.hard_database_ceiling_bytes is not null and t.hard_database_ceiling_bytes > 0 from dpg_control.target_contract t limit 1)
  and not exists (select 1 from pg_namespace n where n.nspname like 'dpg\_catalog%')
  and not exists (select 1 from pg_roles r where r.rolname like 'dpg\_catalog%')
  and (select r.rolcreaterole or r.rolsuper from pg_roles r where r.rolname = current_user)
  and has_database_privilege(current_user, current_database(), 'CREATE')
  and pg_database_size(current_database()) + 30 * 1048576 <= least(350 * 1048576, (select t.hard_database_ceiling_bytes from dpg_control.target_contract t limit 1))
  and not exists (select 1 from pg_default_acl d where d.defaclnamespace = 0 and d.defaclrole = (select r.oid from pg_roles r where r.rolname = current_user))
  and not exists (select 1 from pg_event_trigger e join pg_proc p on p.oid = e.evtfoid join pg_namespace n on n.oid = p.pronamespace where e.evtenabled <> 'D'
    and ((n.nspname = 'public' and p.proname = 'rls_auto_enable' and p.pronargs = 0 and p.prorettype = 'event_trigger'::regtype and p.prosecdef and p.proconfig = array['search_path=pg_catalog'] and md5(p.prosrc) = 'c44fb229ea8a6b0afd04a0a33261c16c') or (e.evtenabled = 'O' and n.nspname = 'extensions' and p.pronargs = 0 and p.prorettype = 'event_trigger'::regtype and p.prosecdef is false
      and p.prolang = (select l.oid from pg_language l where l.lanname = 'plpgsql') and p.proconfig = array['search_path=""']
      and (((e.evtname, e.evtevent, p.proname, md5(p.prosrc)) in (
              ('issue_pg_cron_access', 'ddl_command_end', 'grant_pg_cron_access', '3a3917aad6ddd66182bf45b7490c3029'),
              ('issue_pg_graphql_access', 'ddl_command_end', 'grant_pg_graphql_access', 'dd3f3e2bb94cff45ef24b9cecb6af1c8'),
              ('issue_pg_net_access', 'ddl_command_end', 'grant_pg_net_access', '2ee4e6920eeba3068bcfa838105352e2'))
            and e.evttags = array['CREATE EXTENSION']::text[])
        or ((e.evtname, e.evtevent, p.proname, md5(p.prosrc)) = ('issue_graphql_placeholder', 'sql_drop', 'set_graphql_placeholder', 'a2bc2d00b2cc2f5e8d2d6b8d73e2c360')
            and e.evttags = array['DROP EXTENSION']::text[])
        or ((e.evtname, e.evtevent, p.proname, md5(p.prosrc)) in (
              ('pgrst_ddl_watch', 'ddl_command_end', 'pgrst_ddl_watch', '13ad6c2de901981ef320c4c3fd688d80'),
              ('pgrst_drop_watch', 'sql_drop', 'pgrst_drop_watch', 'af2fdf1fa2d2d85d3e56f51dfa61dbe4'))
            and e.evttags is null)))) is not true) as ok
) q);
-- 2) baseline of every non-pilot object, taken BEFORE the first DDL of this step (transaction-local; the executor's own dpg_release bookkeeping already ran, so it is inside the baseline)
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
select set_config('dpg_catalog.baseline', string_agg(f.component || ':' || f.item_count::text || ':' || f.digest, ';' order by f.component), true) from fp f;
select set_config('dpg_catalog.rowcounts', (select md5(coalesce(string_agg(r.k || '=' || r.c::text, '|' order by r.k), '')) from (select n.nspname || '.' || c.relname as k,
          (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text::bigint as c
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where c.relkind in ('r', 'p') and (n.nspname like 'dpg\_%' or n.nspname = 'public') and n.nspname not in ('dpg_catalog', 'dpg_release')) r), true);
-- M1-DDL-BEGIN
create schema dpg_catalog;
revoke all on schema dpg_catalog from public;
create role dpg_catalog_rw nologin nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls;
create role dpg_catalog_ro nologin nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls;
grant usage on schema dpg_catalog to dpg_catalog_rw, dpg_catalog_ro;

-- Manufacturer-first catalogue (#618). product = one Card = one manufacturer item; sku = one exact sellable code.
create table dpg_catalog.brand (
  code text primary key check (code in ('TOTO', 'INAX')),
  name text not null
);
insert into dpg_catalog.brand (code, name) values ('TOTO', 'TOTO'), ('INAX', 'INAX');

create table dpg_catalog.source_document (
  id bigserial primary key,
  brand text not null references dpg_catalog.brand (code),
  market text not null check (market ~ '^[A-Z]{2}$'),
  kind text not null check (kind in ('product_page', 'catalogue_pdf', 'legacy_export')),
  authority text not null check (authority in ('manufacturer', 'dpg_legacy')),
  url text not null,
  version text,
  captured_on date,
  content_sha256 text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
  unique (url, content_sha256)
);

create table dpg_catalog.product (
  id bigserial primary key,
  brand text not null references dpg_catalog.brand (code),
  market text not null check (market ~ '^[A-Z]{2}$'),
  product_key text not null,
  official_title text,
  display_name text,
  type48 text check (type48 is null or type48 in ('T01', 'T02', 'T03.01', 'T03.02', 'T03.03', 'T04.01', 'T04.02', 'T04.03', 'T04.04', 'T04.05', 'T04.06', 'T04.07', 'T05', 'T06.01', 'T06.02', 'T07.01', 'T07.02', 'T08.01', 'T08.02', 'T08.03', 'T08.04', 'T08.05', 'T08.06', 'T08.07', 'T08.08', 'T08.09', 'T08.10', 'T08.11', 'T08.12', 'T09', 'T10.01', 'T10.02', 'T10.03', 'T10.04', 'T10.05', 'T10.06', 'T10.07', 'T10.08', 'T10.09', 'T10.10', 'T10.11', 'T10.12', 'T10.13', 'T10.14a', 'T10.14b', 'T10.14c', 'T10.15', 'T10.16', 'OUT_OF_SCOPE_KITCHEN')),
  kind text not null check (kind in ('item', 'set', 'part', 'kitchen_out_of_scope')),
  lifecycle text not null default 'current' check (lifecycle in ('current', 'not_seen', 'archived')),
  source_document_id bigint references dpg_catalog.source_document (id),
  updated_at timestamptz not null default now(),
  unique (brand, market, product_key),
  unique (id, brand, market)
);

create table dpg_catalog.sku (
  id bigserial primary key,
  product_id bigint not null,
  brand text not null,
  market text not null,
  mfr_code text not null check (mfr_code !~* '#PARENT$'),
  option_label text,
  is_option boolean not null default false,
  specs jsonb not null default '[]',
  dimensions text,
  msrp_vnd bigint check (msrp_vnd is null or msrp_vnd > 0),
  msrp_promo_vnd bigint check (msrp_promo_vnd is null or msrp_promo_vnd > 0),
  description_chars integer not null default 0,
  essential_missing text[] not null default '{}',
  essential_from_dpg text[] not null default '{}',
  status text not null default 'active' check (status in ('active', 'held', 'archived')),
  updated_at timestamptz not null default now(),
  foreign key (product_id, brand, market) references dpg_catalog.product (id, brand, market) on delete cascade,
  unique (id, brand, market)
);

create table dpg_catalog.code (
  id bigserial primary key,
  sku_id bigint not null,
  brand text not null,
  market text not null,
  raw_code text not null check (raw_code !~* '#PARENT$'),
  code_key text not null check (code_key = upper(regexp_replace(raw_code, '\s', '', 'g'))),
  role text not null check (role in ('primary', 'page_title', 'system_code', 'legacy_dpg')),
  foreign key (sku_id, brand, market) references dpg_catalog.sku (id, brand, market) on delete cascade,
  unique (brand, market, code_key)
);

create table dpg_catalog.code_conflict (
  brand text not null references dpg_catalog.brand (code),
  market text not null,
  code_key text not null,
  claimants jsonb not null,
  state text not null default 'open' check (state in ('open', 'resolved')),
  primary key (brand, market, code_key)
);

create table dpg_catalog.legacy_link (
  sku_id bigint not null references dpg_catalog.sku (id) on delete cascade,
  legacy_product_id integer not null,
  legacy_slug text,
  match text not null check (match in ('exact', 'adapter_rule', 'review')),
  rule text not null,
  primary key (sku_id, legacy_product_id)
);
create unique index legacy_link_one_trusted_sku_per_legacy_row on dpg_catalog.legacy_link (legacy_product_id) where match in ('exact', 'adapter_rule');

create table dpg_catalog.price (
  sku_id bigint primary key references dpg_catalog.sku (id) on delete cascade,
  source text not null check (source in ('dpg_hita', 'dpg_manual')),
  legacy_product_id integer not null,
  list_price numeric(15, 2),
  sale_price numeric(15, 2),
  price numeric(15, 2) not null check (price > 0),
  as_of timestamptz,
  basis text not null check (basis in ('exact', 'adapter_rule')),
  status text not null default 'valid' check (status in ('valid', 'invalidated')),
  invalidated_reason text,
  check ((status = 'valid') = (invalidated_reason is null))
);

create table dpg_catalog.media (
  id bigserial primary key,
  product_id bigint references dpg_catalog.product (id) on delete cascade,
  sku_id bigint references dpg_catalog.sku (id) on delete cascade,
  url text not null,
  source text not null check (source in ('dpg_cdn', 'manufacturer_site')),
  rights text not null check (rights in ('dpg_existing', 'manufacturer_authorized')),
  role text not null default 'photo' check (role in ('photo', 'option', 'technical', 'description', 'placeholder')),
  status text not null default 'candidate' check (status in ('candidate', 'selected', 'excluded')),
  selection_reason text,
  check (product_id is not null or sku_id is not null),
  unique nulls not distinct (product_id, sku_id, url)
);

create table dpg_catalog.exception (
  id bigserial primary key,
  kind text not null check (kind in ('code_conflict', 'placeholder_only', 'ambiguous_code', 'price_conflict', 'unassigned_type', 'duplicate_legacy')),
  subject text not null,
  detail jsonb not null default '{}',
  state text not null default 'open' check (state in ('open', 'resolved', 'accepted')),
  unique (kind, subject)
);

create table dpg_catalog.import_batch (
  id bigserial primary key,
  label text not null,
  input_sha256 text not null,
  state text not null default 'applied' check (state in ('applied', 'rolled_back')),
  created_at timestamptz not null default clock_timestamp()
);

create table dpg_catalog.change_log (
  id bigserial primary key,
  batch_id bigint not null references dpg_catalog.import_batch (id),
  table_name text not null,
  row_pk jsonb not null,
  op text not null check (op in ('insert', 'update')),
  before jsonb
);

-- CA-D12: a controlled Admin exception. It never claims manufacturer verification and never bypasses an identity conflict (see sku_eligibility).
create table dpg_catalog.eligibility_exception (
  id bigserial primary key,
  sku_id bigint not null references dpg_catalog.sku (id) on delete cascade,
  permits text[] not null check (cardinality(permits) > 0 and permits <@ array['list', 'buy', 'quote', 'index']::text[]),
  reviewer text not null check (length(reviewer) > 0),
  reason text not null check (length(reason) > 0),
  evidence_url text not null check (length(evidence_url) > 0),
  claims_manufacturer_verification boolean not null default false check (claims_manufacturer_verification is false),
  status text not null default 'active' check (status in ('active', 'revoked')),
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  check ((status = 'revoked') = (revoked_at is not null))
);

create index sku_product_idx on dpg_catalog.sku (product_id);
create index code_sku_idx on dpg_catalog.code (sku_id);
create index media_product_idx on dpg_catalog.media (product_id);
create index media_sku_idx on dpg_catalog.media (sku_id);
create index change_log_batch_idx on dpg_catalog.change_log (batch_id);
create index eligibility_exception_sku_idx on dpg_catalog.eligibility_exception (sku_id);
alter table dpg_catalog.brand enable row level security;
create policy rw_all on dpg_catalog.brand as permissive for all to dpg_catalog_rw using (true) with check (true);
alter table dpg_catalog.source_document enable row level security;
create policy rw_all on dpg_catalog.source_document as permissive for all to dpg_catalog_rw using (true) with check (true);
alter table dpg_catalog.product enable row level security;
create policy rw_all on dpg_catalog.product as permissive for all to dpg_catalog_rw using (true) with check (true);
alter table dpg_catalog.sku enable row level security;
create policy rw_all on dpg_catalog.sku as permissive for all to dpg_catalog_rw using (true) with check (true);
alter table dpg_catalog.code enable row level security;
create policy rw_all on dpg_catalog.code as permissive for all to dpg_catalog_rw using (true) with check (true);
alter table dpg_catalog.code_conflict enable row level security;
create policy rw_all on dpg_catalog.code_conflict as permissive for all to dpg_catalog_rw using (true) with check (true);
alter table dpg_catalog.legacy_link enable row level security;
create policy rw_all on dpg_catalog.legacy_link as permissive for all to dpg_catalog_rw using (true) with check (true);
alter table dpg_catalog.price enable row level security;
create policy rw_all on dpg_catalog.price as permissive for all to dpg_catalog_rw using (true) with check (true);
alter table dpg_catalog.media enable row level security;
create policy rw_all on dpg_catalog.media as permissive for all to dpg_catalog_rw using (true) with check (true);
alter table dpg_catalog.exception enable row level security;
create policy rw_all on dpg_catalog.exception as permissive for all to dpg_catalog_rw using (true) with check (true);
alter table dpg_catalog.import_batch enable row level security;
create policy rw_all on dpg_catalog.import_batch as permissive for all to dpg_catalog_rw using (true) with check (true);
alter table dpg_catalog.change_log enable row level security;
create policy rw_all on dpg_catalog.change_log as permissive for all to dpg_catalog_rw using (true) with check (true);
alter table dpg_catalog.eligibility_exception enable row level security;
create policy rw_all on dpg_catalog.eligibility_exception as permissive for all to dpg_catalog_rw using (true) with check (true);
grant select, insert, update, delete on all tables in schema dpg_catalog to dpg_catalog_rw;
grant usage, select, update on all sequences in schema dpg_catalog to dpg_catalog_rw;
-- M1-DDL-END
do $c$
begin
  execute format('comment on schema dpg_catalog is %L', 'baseline ' || current_setting('dpg_catalog.baseline'));
end
$c$;
-- FINAL-ROWCOUNT-GUARD: same transaction, executor-visible row counts of dpg_*/public tables (executor ledger schema dpg_release excluded) unchanged since before the first DDL
select 1 / (case when (select md5(coalesce(string_agg(r.k || '=' || r.c::text, '|' order by r.k), '')) from (select n.nspname || '.' || c.relname as k,
          (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text::bigint as c
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where c.relkind in ('r', 'p') and (n.nspname like 'dpg\_%' or n.nspname = 'public') and n.nspname not in ('dpg_catalog', 'dpg_release')) r) = current_setting('dpg_catalog.rowcounts') then 1 else 0 end);
