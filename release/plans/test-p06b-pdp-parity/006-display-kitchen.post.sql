SELECT to_regclass('dpg_catalog.public_display_option') IS NOT NULL AND pg_get_viewdef('dpg_catalog.public_display_option'::regclass) LIKE '%kitchen_out_of_scope%'
   AND NOT has_table_privilege('dpg_catalog_ro', 'dpg_catalog.public_display_option', 'SELECT')
   AND NOT EXISTS (SELECT 1 FROM dpg_catalog.public_display_option WHERE price IS NOT NULL OR can_buy OR can_quote OR can_index) AS ok;
