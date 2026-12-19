SELECT p.prosecdef AND p.provolatile = 's' AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=pg_catalog']
   AND has_function_privilege('dpg_catalog_ro', p.oid, 'EXECUTE')
   AND NOT has_function_privilege('public', p.oid, 'EXECUTE')
   AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
   AND NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')
   AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')
   AND NOT has_table_privilege('dpg_catalog_ro', 'dpg_catalog.code', 'SELECT')
   AND NOT has_table_privilege('dpg_catalog_ro', 'dpg_catalog.product', 'SELECT')
   AND (SELECT count(*) FILTER (WHERE s.exact) FROM dpg_catalog.read_public_search('CS302DE2', ARRAY['cs302de2'], 24) s) = 1
   AND (SELECT count(*) FROM dpg_catalog.read_public_search('A858#W', ARRAY['a858#w'], 24)) = 0
   AND (SELECT count(*) FROM dpg_catalog.read_public_search('BONCAU', ARRAY['bon', 'cau'], 24)) = 24 AS ok
FROM pg_proc p WHERE p.oid = to_regprocedure('dpg_catalog.read_public_search(text,text[],integer)');
