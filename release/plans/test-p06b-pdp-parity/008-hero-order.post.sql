SELECT pg_get_viewdef('dpg_catalog.public_option'::regclass) LIKE '%^legacy:[0-9]+:000$%'
   AND pg_get_viewdef('dpg_catalog.public_display_option'::regclass) LIKE '%^legacy:[0-9]+:000$%'
   AND has_table_privilege('dpg_catalog_ro', 'dpg_catalog.public_option', 'SELECT')
   AND NOT has_table_privilege('dpg_catalog_ro', 'dpg_catalog.public_display_option', 'SELECT')
   AND (SELECT count(*) FROM dpg_catalog.public_option) > 4000 AS ok;
