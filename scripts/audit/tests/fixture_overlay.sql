-- E3 overlay v2 (LOCAL ONLY, synthetic): Supabase-shaped ownership and a NON-superuser operator like Supabase `postgres`
-- (CREATEROLE + BYPASSRLS; SET on dpg_migration; only ADMIN on dpg_commerce_owner, as after commerce-v1/001 revoked its temporary grant).
revoke execute on all functions in schema dpg_app, dpg_commerce, dpg_control from public;
create function dpg_app.series_assignment_guard() returns trigger language plpgsql security definer as $f$begin return new; end$f$;  -- PUBLIC-executable trigger fn, as on TEST
create table if not exists dpg_app.order_items(id int, product_id int); create table if not exists dpg_app.quote_items(id int, product_id int);
create table if not exists dpg_commerce.order_lines(id int, product_id int); create table if not exists dpg_commerce.quote_lines(id int, product_id int);
alter table dpg_app.products enable row level security; alter table dpg_app.products force row level security;
create role dpg_commerce_owner nologin;
alter schema dpg_commerce owner to dpg_commerce_owner;
do $$ declare t record; begin for t in select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='dpg_commerce' and c.relkind in ('r','p') loop
  execute format('alter table dpg_commerce.%I owner to dpg_commerce_owner', t.relname); end loop; end $$;
create role e3_op login createrole bypassrls;
grant dpg_migration to e3_op with inherit true, set true;
grant dpg_commerce_owner to e3_op with admin true, inherit false, set false;
grant create on database postgres to e3_op;
create role dpg_backup_reader login bypassrls nosuperuser nocreatedb nocreaterole noreplication noinherit connection limit 2;
grant usage on schema dpg_app, dpg_control to dpg_backup_reader;
grant select on all tables in schema dpg_app, dpg_control to dpg_backup_reader;
grant select on all sequences in schema dpg_app, dpg_control to dpg_backup_reader;
analyze;
