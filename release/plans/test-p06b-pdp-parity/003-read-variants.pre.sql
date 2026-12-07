SELECT to_regprocedure('dpg_catalog.read_public_variants(bigint[])') IS NULL
   AND to_regclass('dpg_catalog.relation') IS NOT NULL
   AND has_table_privilege('dpg_catalog_ro', 'dpg_catalog.public_option', 'SELECT')
   AND NOT has_any_column_privilege('dpg_catalog_ro', 'dpg_catalog.relation', 'SELECT') AS ok;
