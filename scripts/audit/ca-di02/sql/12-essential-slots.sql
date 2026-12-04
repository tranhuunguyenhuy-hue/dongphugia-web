-- CA-DI02 #647 · 12 · Essential/display attribute slots on public options (reproduces PM baseline 2,264/2,297 and material 1,330/2,184)
-- Target: TEST uybumsnyqpwcidjxmfsv, schema dpg_catalog. Read-only SELECT. Uses attribute_required (actual view) and attribute_effective.
-- Output: docs/project-ca/audit-ca-di02/out/12-essential-slots.json
WITH po AS (SELECT o.sku_id, p.id product_id, p.type48, p.brand FROM dpg_catalog.public_option o JOIN dpg_catalog.sku s ON s.id=o.sku_id JOIN dpg_catalog.product p ON p.id=s.product_id),
req AS (SELECT po.*, r.attribute_key, r.requirement, r.scope FROM po JOIN dpg_catalog.attribute_required r ON r.type48=po.type48),
ev AS (SELECT req.*, (SELECT e.state FROM dpg_catalog.attribute_effective e WHERE e.sku_id=req.sku_id AND e.attribute_key=req.attribute_key LIMIT 1) st,
         d.filterable FROM req LEFT JOIN dpg_catalog.attribute_def d ON d.key=req.attribute_key)
SELECT jsonb_build_object(
 'required_rows_by_requirement', (SELECT jsonb_object_agg(k,n) FROM (SELECT requirement||'|'||scope k, count(*) n FROM dpg_catalog.attribute_required GROUP BY 1) q),
 'slots_by_requirement_state', (SELECT jsonb_object_agg(k,n) FROM (SELECT requirement||'|'||coalesce(st,'missing') k, count(*) n FROM ev GROUP BY 1) q),
 'essential_by_type_key_state', (SELECT jsonb_object_agg(k,n) FROM (SELECT type48||'|'||attribute_key||'|f='||coalesce(filterable::text,'?')||'|'||coalesce(st,'missing') k, count(*) n FROM ev WHERE requirement='essential' GROUP BY 1) q),
 'material_public_options', (SELECT jsonb_build_object('known',count(*) FILTER (WHERE EXISTS (SELECT 1 FROM dpg_catalog.attribute_effective e WHERE e.sku_id=po.sku_id AND e.attribute_key='material' AND e.state='known')),'options',count(*)) FROM po),
 'digest_md5', (SELECT md5(string_agg(sku_id||':'||attribute_key||':'||coalesce(st,'missing'), ',' ORDER BY sku_id, attribute_key)) FROM ev)
) AS essential_slots;
