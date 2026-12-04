-- CA-DI02 #647 · 01b · Legacy source baseline (TOTO/INAX rows and is_active), for reconciliation with the PM baseline
-- Target: Production bonxyxluzlxfkdetryoo, schema dpg_app (legacy). Read-only SELECT. Aggregates only.
-- The frozen 6,531-ID list lives in the private evidence lane; this query counts the current source (frozen 6,531 + 312 refresh).
-- Output: docs/project-ca/audit-ca-di02/out/01b-legacy-baseline.json
SELECT jsonb_build_object(
  'by_brand_active', (SELECT jsonb_object_agg(k, n) FROM (
      SELECT b.name || '|active=' || p.is_active k, count(*) n
      FROM dpg_app.products p JOIN dpg_app.brands b ON b.id = p.brand_id
      WHERE b.name IN ('TOTO', 'INAX') GROUP BY 1) q),
  'total_toto_inax', (SELECT count(*) FROM dpg_app.products p JOIN dpg_app.brands b ON b.id = p.brand_id WHERE b.name IN ('TOTO', 'INAX'))
) AS legacy_baseline;
