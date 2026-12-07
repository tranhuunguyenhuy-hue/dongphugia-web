SELECT to_regprocedure('dpg_catalog.read_public_sale_skus(text[])') IS NULL
   AND to_regclass('dpg_catalog.price') IS NOT NULL
   AND to_regclass('dpg_catalog.public_option') IS NOT NULL
   AND has_table_privilege('dpg_catalog_ro', 'dpg_catalog.public_option', 'SELECT')
   AND NOT has_any_column_privilege('dpg_catalog_ro', 'dpg_catalog.price', 'SELECT') AS ok;
