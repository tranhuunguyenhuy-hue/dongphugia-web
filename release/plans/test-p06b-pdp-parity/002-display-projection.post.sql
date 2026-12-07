-- Evaluated before apply as well as after.
SELECT to_regclass('dpg_catalog.public_display_option') IS NOT NULL
   AND NOT has_table_privilege('dpg_catalog_ro', 'dpg_catalog.public_display_option', 'SELECT')
   AND EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('dpg_catalog.read_public_display(text,bigint[])')
       AND p.prosecdef AND p.provolatile = 's' AND p.proconfig @> ARRAY['search_path=pg_catalog']
       AND has_function_privilege('dpg_catalog_ro', p.oid, 'EXECUTE') AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
       AND NOT has_function_privilege('authenticated', p.oid, 'EXECUTE'))
   AND EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('dpg_catalog.read_public_option_extras(bigint[])') AND p.prosrc LIKE '%public_display_option%')
   AND EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('dpg_catalog.read_public_legacy_redirect(text[])') AND p.prosrc LIKE '%public_display_option%')
   AND NOT EXISTS (SELECT 1 FROM dpg_catalog.public_display_option WHERE price IS NOT NULL OR can_buy OR can_quote OR can_index)
   AND NOT EXISTS (SELECT 1 FROM dpg_catalog.public_display_option d JOIN dpg_catalog.public_option o ON o.sku_id = d.sku_id) AS ok;
