-- CA-DI02 #647 · 07c legacy DPG spec inventory. READ-ONLY, Production dpg_app (legacy V1 tables). Aggregates only.
-- The committed output omits per-source provenance strings; run locally to see them. No row-level data is exported.
WITH v AS (
  SELECT d.key, d.label, d.is_filterable f, d.data_type dt, psv.product_id, p.product_type pt,
    lower(coalesce(o.value, psv.value_text, psv.value_number::text, psv.value_json::text)) val, psv.source, psv.confidence
  FROM dpg_app.product_spec_values psv JOIN dpg_app.spec_definitions d ON d.id=psv.spec_definition_id
  JOIN dpg_app.products p ON p.id=psv.product_id LEFT JOIN dpg_app.spec_options o ON o.id=psv.option_id
), a AS (
  SELECT key, label, f, dt, count(DISTINCT product_id) n, count(DISTINCT val) card FROM v GROUP BY 1,2,3,4
), t AS (
  SELECT key, string_agg(pt||'='||n, ',' ORDER BY n DESC) pts FROM (SELECT key, coalesce(pt,'-') pt, count(DISTINCT product_id) n, row_number() OVER (PARTITION BY key ORDER BY count(DISTINCT product_id) DESC) rn FROM v GROUP BY 1,2) q WHERE rn<=4 GROUP BY 1
), s AS (
  SELECT key, string_agg(src, ',') srcs FROM (SELECT key, coalesce(source,'-')||'/'||coalesce(confidence,'-')||'='||count(*) src FROM v GROUP BY key, source, confidence) q GROUP BY 1
)
SELECT jsonb_build_object('n_defs',(SELECT count(*) FROM dpg_app.spec_definitions),'n_values',(SELECT count(*) FROM dpg_app.product_spec_values),
 'specs', (SELECT jsonb_agg(jsonb_build_array(a.key, a.label, a.f, a.dt, a.n, a.card, t.pts, s.srcs) ORDER BY a.n DESC) FROM a JOIN t USING (key) JOIN s USING (key))) legacy_specs;
