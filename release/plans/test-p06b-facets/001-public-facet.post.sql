-- The release checker evaluates this query before the function is created as well as after apply.
SELECT EXISTS (
  SELECT 1 FROM pg_proc p
  WHERE p.oid = to_regprocedure('dpg_catalog.read_public_facets(text[])')
    AND p.prosecdef AND p.provolatile = 's'
    AND p.proconfig @> ARRAY['search_path=pg_catalog']
    AND has_function_privilege('dpg_catalog_ro', p.oid, 'EXECUTE')
    AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
    AND NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')
    AND NOT has_any_column_privilege('dpg_catalog_ro', 'dpg_catalog.attribute_effective', 'SELECT')
) AS ok;
