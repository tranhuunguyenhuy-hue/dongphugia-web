-- Evaluated before apply as well as after. The new body is in place with the same signature, return type, owner, security,
-- volatility, search_path and EXECUTE ACL; then (only then: CASE evaluates the bounded comparison lazily) the new function and the
-- previous body give the same rows, with multiplicity, for a deterministic sample of 200 mapped slugs (one evaluation of the
-- previous body, the cost of one legacy request today).
SELECT CASE WHEN EXISTS (
    SELECT 1 FROM pg_proc p
    WHERE p.oid = to_regprocedure('dpg_catalog.read_public_legacy_redirect(text[])')
      AND md5(p.prosrc) = '563ca405cd784ed08fc7a372c833dd63'
      AND pg_get_function_result(p.oid) = 'TABLE(legacy_slug text, mfr_code text, state text)'
      AND pg_get_userbyid(p.proowner) = 'postgres'
      AND p.prosecdef AND p.provolatile = 's'
      AND p.proconfig = ARRAY['search_path=pg_catalog']
      AND p.proacl::text = '{postgres=X/postgres,dpg_catalog_ro=X/postgres}'
      AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
      AND NOT has_function_privilege('authenticated', p.oid, 'EXECUTE'))
  THEN NOT EXISTS (
    WITH sample AS (
      SELECT ARRAY(SELECT legacy_slug FROM dpg_catalog.legacy_link WHERE match IN ('exact', 'adapter_rule') ORDER BY legacy_slug LIMIT 200) AS slugs),
    fresh AS (
      SELECT r.legacy_slug, r.mfr_code, r.state FROM sample, dpg_catalog.read_public_legacy_redirect(sample.slugs) r),
    previous AS (
      SELECT l.legacy_slug, coalesce(o.mfr_code, d.mfr_code) AS mfr_code,
             CASE WHEN o.sku_id IS NOT NULL OR d.sku_id IS NOT NULL THEN 'public' WHEN s.status = 'archived' THEN 'retired' ELSE 'held' END AS state
      FROM sample, dpg_catalog.legacy_link l JOIN dpg_catalog.sku s ON s.id = l.sku_id
      LEFT JOIN dpg_catalog.public_option o ON o.sku_id = l.sku_id AND o.market = 'VN'
      LEFT JOIN dpg_catalog.public_display_option d ON d.sku_id = l.sku_id
      WHERE l.legacy_slug = ANY(sample.slugs[1:200]) AND l.match IN ('exact', 'adapter_rule'))
    (SELECT * FROM fresh EXCEPT ALL SELECT * FROM previous)
    UNION ALL
    (SELECT * FROM previous EXCEPT ALL SELECT * FROM fresh))
  ELSE false END AS ok;
