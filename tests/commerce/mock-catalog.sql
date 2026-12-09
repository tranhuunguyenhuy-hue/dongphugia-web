-- TEST-target stand-ins: the two TEST-only M3 roles the plan's target proof looks for (never the Production roles), and the legacy transport state of the existing TEST login
-- (SET-only memberships of the two obsolete intake roles). Idempotent; roles are cluster-wide, the test drops them when it finishes.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'dpg_admin_m3_test') then create role dpg_admin_m3_test nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'dpg_public_m3_test') then create role dpg_public_m3_test nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'dpg_commerce_intake') then create role dpg_commerce_intake nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'dpg_order_intake') then create role dpg_order_intake nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'dpg_order_intake_login') then create role dpg_order_intake_login login nosuperuser nocreatedb nocreaterole noinherit connection limit 5; end if;
end $$;
grant dpg_commerce_intake to dpg_order_intake_login with inherit false, set true, admin false;
grant dpg_order_intake to dpg_order_intake_login with inherit false, set true, admin false;
-- Test-only stand-in for the Catalogue projection that dpg_txn reads (dpg_catalog.public_option / public_option_voucher). Same column names and meaning as TEST; synthetic rows.
create schema dpg_catalog;
create table dpg_catalog.public_option (
  sku_id bigint primary key, product_id bigint not null, brand text not null, market text not null default 'VN', mfr_code text not null, option_label text,
  is_option boolean not null default true, product_key text, type48 text, name text not null, official_title text, price numeric, list_price numeric, sale_price numeric,
  price_basis text, priced boolean not null default false, can_buy boolean not null default false, can_quote boolean not null default false, can_index boolean not null default true,
  via_exception boolean not null default false, image_url text, image_state text default 'missing'
);
create table dpg_catalog.public_option_voucher (sku_id bigint not null, amount_vnd bigint not null, stacking text, applies_to text, conditions text, as_of timestamptz);
insert into dpg_catalog.public_option (sku_id, product_id, brand, mfr_code, option_label, product_key, type48, name, price, list_price, sale_price, priced, can_buy, can_quote) values
 (1001, 1, 'TOTO', 'CS302DE2#W', 'Trắng', 'CS302DE2', 'T01.01', 'Bồn cầu hai khối Eco-washer', 6009000, 8012000, 6009000, true, true, true),
 (1002, 2, 'INAX', 'AL-2094VFC/BW1', 'Trắng', 'AL-2094VFC', 'T02.01', 'Chậu lavabo âm bàn', 1972800, 2740000, 1972800, true, true, true),
 (1003, 3, 'TOTO', 'FBY1756PTGE#W', 'Trắng', 'FBY1756', 'T05.01', 'Bồn tắm gang tráng men', 161049600, 201312000, 161049600, true, true, true),
 (1004, 4, 'INAX', 'NOPRICE-1', null, 'NOPRICE1', 'T03.01', 'Sản phẩm chưa có giá bán', null, null, null, false, false, true),
 (1005, 5, 'TOTO', 'NOQUOTE-1', null, 'NOQUOTE1', 'T03.01', 'Sản phẩm không báo giá', 1000000, 1000000, null, true, true, false),
 (1006, 6, 'TOTO', 'NEITHER-1', null, 'NEITHER1', 'T03.01', 'Không mua không báo giá', null, null, null, false, false, false),
 (1007, 7, 'TOTO', 'TH557', null, 'TH557', 'T04.01', 'Vòi sen', 3500000, 3500000, null, true, true, true);
update dpg_catalog.public_option set market = 'VN';
insert into dpg_catalog.public_option_voucher values (1001, 801200, 'single_use', 'retail_cart', null, now());

-- Same call shape as the TEST catalogue function the Worker and the order function read (kind 'voucher' rows, value as text). Synthetic.
create function dpg_catalog.read_public_option_extras(sku_ids bigint[])
  returns table (sku_id bigint, kind text, key text, label text, value text, value_type text, unit text, display_order integer, url text, role text, rights text, width integer, height integer)
  language sql stable as $fn$
  select v.sku_id, 'voucher'::text, null::text, v.stacking, v.amount_vnd::text, v.applies_to, 'VND'::text, 0, null::text, null::text, null::text, null::integer, null::integer
  from dpg_catalog.public_option_voucher v where v.sku_id = any (sku_ids)
$fn$;
