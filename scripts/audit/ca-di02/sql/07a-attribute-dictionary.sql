-- CA-DI02 #647 · 07a attribute dictionary, applicability and value state/source/scope. READ-ONLY, TEST only.
WITH av AS (SELECT v.attribute_key, v.state, v.source, coalesce(v.sku_id, NULL) sku_id, v.product_id, coalesce(v.value_text, v.value_num::text, v.value_json::text) val FROM dpg_catalog.attribute_value v)
SELECT jsonb_build_object(
 'defs', (SELECT jsonb_agg(jsonb_build_object('key',key,'label',label_vi,'scope',scope,'type',value_type,'unit',unit,'filterable',filterable,'enum_n',jsonb_array_length(coalesce(enum_values,'[]'::jsonb)),'enum',enum_values) ORDER BY display_order) FROM dpg_catalog.attribute_def),
 'applicability', (SELECT jsonb_object_agg(type48, a) FROM (SELECT type48, jsonb_agg(attribute_key||':'||requirement ORDER BY attribute_key) a FROM dpg_catalog.attribute_applicability GROUP BY 1) q),
 'value_state_source', (SELECT jsonb_object_agg(k,n) FROM (SELECT attribute_key||'|'||state||'|'||source k, count(*) n FROM av GROUP BY 1) q),
 'scope_of_values', (SELECT jsonb_object_agg(k,n) FROM (SELECT attribute_key||'|'||CASE WHEN sku_id IS NOT NULL THEN 'sku' ELSE 'product' END k, count(*) n FROM av GROUP BY 1) q)
) AS attr_dictionary;
