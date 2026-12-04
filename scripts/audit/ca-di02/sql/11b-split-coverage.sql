-- CA-DI02 #647 · 11b coverage of the temperature / mount / sensor parts after splitting compound values. READ-ONLY, TEST only, public Cards.
WITH v AS (
  SELECT o.type48, o.product_id, a.attribute_key k, lower(btrim(coalesce(a.value_text, a.value_num::text))) val
  FROM dpg_catalog.public_option o JOIN dpg_catalog.attribute_value a ON a.state='known' AND a.sku_id=o.sku_id
  WHERE (o.type48 IN ('T04.02','T04.03','T04.04') AND a.attribute_key='shower_function') OR (o.type48='T04.01' AND a.attribute_key='water_type')
), f AS (
  SELECT DISTINCT v.type48, v.product_id, btrim(x) val FROM v CROSS JOIN LATERAL unnest(string_to_array(v.val,';')) x
)
SELECT jsonb_object_agg(type48, jsonb_build_object('temp_products', t, 'mount_products', m, 'control_sensor_products', s)) split_coverage FROM (
  SELECT type48, count(DISTINCT product_id) FILTER (WHERE val IN ('nóng lạnh','lạnh','nhiệt độ','nong_lanh','lanh','nhiet_do')) t,
    count(DISTINCT product_id) FILTER (WHERE val IN ('cây','âm tường','gắn tường','đặt sàn')) m,
    count(DISTINCT product_id) FILTER (WHERE val IN ('cam_ung')) s
  FROM f GROUP BY 1) q;
