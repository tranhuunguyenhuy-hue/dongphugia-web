-- Drift guard (also the post-rollback condition): the function is exactly the current definition, with its owner, security,
-- volatility, search_path and EXECUTE ACL, and every object it reads exists.
SELECT EXISTS (
    SELECT 1 FROM pg_proc p
    WHERE p.oid = to_regprocedure('dpg_catalog.read_public_legacy_redirect(text[])')
      AND md5(pg_get_functiondef(p.oid)) = 'a2d5e8292734ef3ebc3dc0926e001753'
      AND md5(p.prosrc) = 'e30709b3560d681343b541e4715aefa9'
      AND pg_get_userbyid(p.proowner) = 'postgres'
      AND p.prosecdef AND p.provolatile = 's'
      AND p.proconfig = ARRAY['search_path=pg_catalog']
      AND p.proacl::text = '{postgres=X/postgres,dpg_catalog_ro=X/postgres}'
      AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
      AND NOT has_function_privilege('authenticated', p.oid, 'EXECUTE'))
  AND to_regclass('dpg_catalog.legacy_link') IS NOT NULL
  AND to_regclass('dpg_catalog.sku') IS NOT NULL
  AND to_regclass('dpg_catalog.public_option') IS NOT NULL
  AND to_regclass('dpg_catalog.public_display_option') IS NOT NULL AS ok;
