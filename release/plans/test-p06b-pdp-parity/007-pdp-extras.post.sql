SELECT pg_get_functiondef('dpg_catalog.read_public_option_extras(bigint[])'::regprocedure) LIKE '%legacy_content_public%'
   AND pg_get_functiondef('dpg_catalog.read_public_option_extras(bigint[])'::regprocedure) LIKE '%public_display_option%'
   AND has_function_privilege('dpg_catalog_ro', 'dpg_catalog.read_public_option_extras(bigint[])', 'EXECUTE')
   AND NOT has_function_privilege('public', 'dpg_catalog.read_public_option_extras(bigint[])', 'EXECUTE')
   AND EXISTS (SELECT 1 FROM dpg_catalog.read_public_option_extras(ARRAY[4745]::bigint[]) x WHERE x.kind = 'content' AND x.value_type = 'legacy') AS ok;
