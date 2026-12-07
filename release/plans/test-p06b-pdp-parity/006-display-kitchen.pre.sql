SELECT to_regclass('dpg_catalog.public_display_option') IS NOT NULL AND pg_get_viewdef('dpg_catalog.public_display_option'::regclass) NOT LIKE '%kitchen_out_of_scope%' AS ok;
