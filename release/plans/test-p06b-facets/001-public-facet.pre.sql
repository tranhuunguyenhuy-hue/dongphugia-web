SELECT to_regprocedure('dpg_catalog.read_public_facets(text[])') IS NULL
   AND to_regclass('dpg_catalog.attribute_effective') IS NOT NULL
   AND to_regclass('dpg_catalog.attribute_required') IS NOT NULL
   AND has_table_privilege('dpg_catalog_ro', 'dpg_catalog.public_option', 'SELECT')
   AND NOT has_any_column_privilege('dpg_catalog_ro', 'dpg_catalog.attribute_effective', 'SELECT') AS ok;
