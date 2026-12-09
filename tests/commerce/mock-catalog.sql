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
