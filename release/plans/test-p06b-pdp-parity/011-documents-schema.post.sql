SELECT to_regclass('dpg_catalog.legacy_document') IS NOT NULL
   AND to_regprocedure('dpg_catalog.read_public_documents(bigint[])') IS NOT NULL
   AND has_function_privilege('dpg_catalog_ro', 'dpg_catalog.read_public_documents(bigint[])', 'EXECUTE')
   AND NOT has_function_privilege('public', 'dpg_catalog.read_public_documents(bigint[])', 'EXECUTE')
   AND NOT has_table_privilege('dpg_catalog_ro', 'dpg_catalog.legacy_document', 'SELECT')
   AND NOT has_table_privilege('public', 'dpg_catalog.legacy_document', 'SELECT') AS ok;
