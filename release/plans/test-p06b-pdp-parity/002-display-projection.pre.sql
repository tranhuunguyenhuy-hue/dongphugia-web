SELECT to_regclass('dpg_catalog.public_display_option') IS NULL
   AND to_regprocedure('dpg_catalog.read_public_display(text,bigint[])') IS NULL
   AND to_regprocedure('dpg_catalog.read_public_option_extras(bigint[])') IS NOT NULL
   AND to_regprocedure('dpg_catalog.read_public_legacy_redirect(text[])') IS NOT NULL
   AND to_regclass('dpg_catalog.sku_readiness') IS NOT NULL
   AND has_table_privilege('dpg_catalog_ro', 'dpg_catalog.public_option', 'SELECT')
   AND NOT has_table_privilege('dpg_catalog_ro', 'dpg_catalog.sku_readiness', 'SELECT') AS ok;
