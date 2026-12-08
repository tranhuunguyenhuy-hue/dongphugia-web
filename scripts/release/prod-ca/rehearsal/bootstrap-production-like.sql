-- Local rehearsal database shaped like Production for the pieces the Catalogue plan touches (no Production data, no secrets).
-- `postgres` is a NON-superuser (CREATEROLE, BYPASSRLS), as on Supabase. The executor's `ci` target is a loopback database whose contract row says ci_synthetic.
select 'create database rehearsal' where not exists (select 1 from pg_database where datname = 'rehearsal') \gexec
do $$ declare r text; begin
  if not exists (select 1 from pg_roles where rolname = 'postgres') then
    create role postgres login createrole createdb bypassrls password null;
  end if;
  foreach r in array array['anon','authenticated','service_role'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I nologin', r); end if;
  end loop;
  if not exists (select 1 from pg_roles where rolname = 'dpg_public_catalogue') then
    create role dpg_public_catalogue login noinherit connection limit 5;
    alter role dpg_public_catalogue set statement_timeout = '5s';
    alter role dpg_public_catalogue set lock_timeout = '1s';
    alter role dpg_public_catalogue set idle_in_transaction_session_timeout = '15s';
    alter role dpg_public_catalogue set default_transaction_read_only = 'on';
  end if;
end $$;
\connect rehearsal supabase_admin
alter database rehearsal owner to postgres;
grant all on schema public to postgres;
create schema if not exists dpg_control authorization postgres;
create table if not exists dpg_control.target_contract (
  singleton boolean primary key default true, project_name text not null, region text not null, environment text not null, data_class text not null default 'rehearsal',
  production_data_allowed boolean not null, production_credentials_allowed boolean not null default false, production_writes_allowed boolean not null, hard_database_ceiling_bytes bigint not null);
alter table dpg_control.target_contract owner to postgres;
insert into dpg_control.target_contract (project_name, region, environment, production_data_allowed, production_writes_allowed, hard_database_ceiling_bytes)
  values ('dpg-release-ci', 'local', 'ci_synthetic', false, false, 367001600) on conflict do nothing;
-- Production-like ceiling contract objects (definitions read from Production 2026-12-08; function bodies match prosrc md5 pinned in ceiling.mjs)
alter table dpg_control.target_contract add constraint target_contract_hard_database_ceiling_bytes_check check (hard_database_ceiling_bytes = 367001600);
\ir ceiling-old-state.sql
-- stand-ins for existing Production objects that must stay untouched by the plan
create schema if not exists dpg_app authorization postgres;
create table if not exists dpg_app.products (id int primary key, name text);
insert into dpg_app.products values (1, 'existing product') on conflict do nothing;
grant usage on schema dpg_app to dpg_public_catalogue;
create trigger leo538_free_tier_headroom after insert or update on dpg_app.products for each statement execute function dpg_control.enforce_free_tier_headroom_statement();
alter view dpg_control.free_tier_database_guard owner to postgres;
alter function dpg_control.assert_free_tier_headroom(bigint) owner to postgres;
alter function dpg_control.enforce_free_tier_headroom() owner to postgres;
alter function dpg_control.enforce_free_tier_headroom_statement() owner to postgres;
-- stand-ins for the Production Blog tables (column lists read from Production 2026-12-08); the public login has NO privilege on them before the plan
create table if not exists dpg_app.blog_categories (id int primary key, name text, slug text, description text, thumbnail_url text, is_active boolean, sort_order int, seo_title text, seo_description text, created_at timestamptz, updated_at timestamptz);
create table if not exists dpg_app.blog_posts (id int primary key, title text, slug text, excerpt text, content text, category_id int, thumbnail_url text, cover_image_url text, seo_title text, seo_description text, seo_keywords text, reading_time int, view_count int, status text, published_at timestamptz, author_name text, author_avatar text, is_featured boolean, is_pinned boolean, created_at timestamptz, updated_at timestamptz);
alter table dpg_app.blog_categories owner to postgres;
alter table dpg_app.blog_posts owner to postgres;
