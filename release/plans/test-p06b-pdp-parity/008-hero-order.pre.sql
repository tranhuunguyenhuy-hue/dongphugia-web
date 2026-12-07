SELECT pg_get_viewdef('dpg_catalog.public_option'::regclass) NOT LIKE '%selection_reason%'
   AND pg_get_viewdef('dpg_catalog.public_display_option'::regclass) NOT LIKE '%selection_reason%' AS ok;
