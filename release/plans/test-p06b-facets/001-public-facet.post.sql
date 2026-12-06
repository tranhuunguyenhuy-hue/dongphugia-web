SELECT has_function_privilege('dpg_catalog_ro', 'dpg_catalog.read_public_facets(text[])', 'EXECUTE')
   AND NOT has_function_privilege('anon', 'dpg_catalog.read_public_facets(text[])', 'EXECUTE')
   AND NOT has_function_privilege('authenticated', 'dpg_catalog.read_public_facets(text[])', 'EXECUTE')
   AND NOT has_any_column_privilege('dpg_catalog_ro', 'dpg_catalog.attribute_effective', 'SELECT')
   AND EXISTS (SELECT 1 FROM dpg_catalog.read_public_facets(ARRAY['T01'])) AS ok;
