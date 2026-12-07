SELECT to_regprocedure('dpg_catalog.read_public_code_matches(text)') IS NOT NULL
   AND has_function_privilege('dpg_catalog_ro', 'dpg_catalog.read_public_code_matches(text)', 'EXECUTE')
   AND NOT has_function_privilege('public', 'dpg_catalog.read_public_code_matches(text)', 'EXECUTE')
   AND (SELECT count(*) FROM dpg_catalog.read_public_code_matches('MS625DE4XW')) = 1 AS ok;
