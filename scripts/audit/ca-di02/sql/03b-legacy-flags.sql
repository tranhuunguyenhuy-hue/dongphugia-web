-- CA-DI02 #647 · 03b legacy commercial flags for the ready-not-active backlog. READ-ONLY, Production dpg_app.products (SELECT only).
-- ids = legacy_product_id of every exact/adapter_rule legacy_link (TEST) on a gate-ready held SKU of a current not-public Product
-- (population of 03-activation-projection.sql); 1,030 ids, list md5 9ec633fe199bbc2337be2e34633602e0. Output: out/03b-legacy-flags-ready-not-public.json.
WITH ids AS (SELECT unnest(string_to_array(:'ca_di02_legacy_ids', ','))::int id),
j AS (SELECT p.* FROM ids JOIN dpg_app.products p ON p.id=ids.id)
SELECT (SELECT count(*) FROM j) n,
 (SELECT jsonb_object_agg(k, c) FROM (
  SELECT coalesce(is_active::text,'∅')||'|'||coalesce(sale_status,'∅')||'|pub='||coalesce(publication_status,'∅')||'|pdp='||coalesce(pdp_visibility,'∅')||'|search='||coalesce(search_visibility,'∅')||'|canon='||coalesce(canonical_price_status,'∅') k, count(*) c
  FROM j GROUP BY 1) q) breakdown,
 (SELECT jsonb_object_agg(k, c) FROM (SELECT coalesce(listing_reason,'∅') k, count(*) c FROM j GROUP BY 1) q) listing_reason,
 (SELECT jsonb_object_agg(k, c) FROM (SELECT date_trunc('year',updated_at)::date::text k, count(*) c FROM j GROUP BY 1) q) updated_year;
