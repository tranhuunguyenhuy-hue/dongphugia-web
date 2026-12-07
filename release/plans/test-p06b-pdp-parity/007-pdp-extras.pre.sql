SELECT to_regprocedure('dpg_catalog.read_public_option_extras(bigint[])') IS NOT NULL
   AND pg_get_functiondef('dpg_catalog.read_public_option_extras(bigint[])'::regprocedure) NOT LIKE '%legacy_content_public%'
   AND to_regclass('dpg_catalog.legacy_content_public') IS NOT NULL AS ok;
