SELECT to_regprocedure('dpg_catalog.read_public_search(text,text[],integer)') IS NULL
   AND has_table_privilege('dpg_catalog_ro', 'dpg_catalog.public_option', 'SELECT')
   AND NOT has_table_privilege('dpg_catalog_ro', 'dpg_catalog.code', 'SELECT')
   AND NOT has_table_privilege('dpg_catalog_ro', 'dpg_catalog.product', 'SELECT') AS ok;
