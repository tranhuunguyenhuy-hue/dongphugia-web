-- CA-DI02 #647 · 07d legacy spec candidates for design facets, TOTO+INAX legacy products by legacy product_type.
-- READ-ONLY, Production dpg_app. coverage[key|brand|legacy_type] = [products with value, distinct values, up to 6 sample values (30 chars)].
-- Legacy values are DPG legacy (retailer-normalised) evidence, NOT manufacturer-verified; finish lists ("Lớp mạ (màu)") are group-level.
WITH b AS (SELECT id, name FROM dpg_app.brands WHERE upper(name) IN ('TOTO','INAX')),
p AS (SELECT p.id, b.name brand, p.product_type pt FROM dpg_app.products p JOIN b ON b.id=p.brand_id),
cand AS (SELECT id, key FROM dpg_app.spec_definitions WHERE key IN ('Kiểu thoát','Loại nắp','Vị trí lắp vòi','Kiểu lắp vòi','Loại vòi','Độ cao vòi','Lớp mạ (màu)','Màu sắc','Chế độ','Điều khiển','Hình dáng','Số lỗ bắt vòi','Lỗ bắt vòi','Kích thước bát sen','Kiểu dáng','Chiều Dài Bồn Tắm','Tính năng bồn tắm','Số thanh','Số móc','Số tầng','Đèn Led','Kiểu Dáng Gương','Vị trí lắp','Kết hợp van xả','Loại Van Xả Tiểu','Chất liệu','Nguồn','Loại thân cầu','Thiết kế','Kiểu xả','Hệ thống xả','Tâm xả','Vị trí yếm','Size tủ chậu','Số món phụ kiện','Chế độ sấy','Loại chậu rửa mặt','Số đường nước','Chức năng van','Đường kính lỗ chờ'))
SELECT jsonb_build_object(
 'denominators', (SELECT jsonb_object_agg(brand||'|'||coalesce(pt,'-'), n) FROM (SELECT brand, pt, count(*) n FROM p GROUP BY 1,2) q),
 'coverage', (SELECT jsonb_object_agg(k, v) FROM (
   SELECT c.key||'|'||p.brand||'|'||coalesce(p.pt,'-') k, jsonb_build_array(count(DISTINCT p.id), count(DISTINCT lower(coalesce(o.value, psv.value_text, psv.value_number::text))), (array_agg(DISTINCT left(lower(coalesce(o.value, psv.value_text, psv.value_number::text)),30)))[1:6]) v
   FROM p JOIN dpg_app.product_spec_values psv ON psv.product_id=p.id JOIN cand c ON c.id=psv.spec_definition_id LEFT JOIN dpg_app.spec_options o ON o.id=psv.option_id
   GROUP BY c.key, p.brand, p.pt HAVING count(DISTINCT p.id)>=3) q),
 'colors', (SELECT jsonb_build_object('n', count(*), 'with_hex', count(*) FILTER (WHERE hex_code IS NOT NULL AND hex_code<>''), 'products_with_color_id', (SELECT count(*) FROM p JOIN dpg_app.products pp ON pp.id=p.id WHERE pp.color_id IS NOT NULL), 'by_color', (SELECT jsonb_object_agg(c2.name, n) FROM (SELECT pp.color_id, count(*) n FROM p JOIN dpg_app.products pp ON pp.id=p.id WHERE pp.color_id IS NOT NULL GROUP BY 1) q JOIN dpg_app.colors c2 ON c2.id=q.color_id)) FROM dpg_app.colors)
) legacy_toto_inax_specs;
