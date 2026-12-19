-- One row in every state: false when the function is absent (release-check runs this before apply). The smoke reads run through
-- query_to_xml only when the function exists, so this check never references a missing function at parse time.
SELECT coalesce((
  SELECT p.prosecdef AND p.provolatile = 's' AND pg_get_userbyid(p.proowner) = 'postgres'
     AND p.proconfig = ARRAY['search_path=pg_catalog, pg_temp']
     AND has_function_privilege('dpg_catalog_ro', p.oid, 'EXECUTE')
     AND NOT has_function_privilege('public', p.oid, 'EXECUTE')
     -- Effective EXECUTE (inheritance included): only the owner, the public reader and superusers; no other role.
     AND NOT EXISTS (SELECT 1 FROM pg_roles r WHERE NOT r.rolsuper AND r.rolname NOT IN ('postgres', 'dpg_catalog_ro')
                     AND has_function_privilege(r.oid, p.oid, 'EXECUTE'))
     AND NOT has_table_privilege('dpg_catalog_ro', 'dpg_catalog.code', 'SELECT')
     AND NOT has_table_privilege('dpg_catalog_ro', 'dpg_catalog.product', 'SELECT')
     AND NOT has_table_privilege('dpg_catalog_ro', 'dpg_catalog.sku', 'SELECT')
     AND (xpath('/row/n/text()', query_to_xml('SELECT count(*) FILTER (WHERE s.exact) AS n FROM dpg_catalog.read_public_search(''CS302DE2'', ARRAY[''cs302de2''], 24) s', false, true, '')))[1]::text = '1'
     AND (xpath('/row/n/text()', query_to_xml('SELECT count(*) AS n FROM dpg_catalog.read_public_search(''A858#W'', ARRAY[''a858#w''], 24) s', false, true, '')))[1]::text = '0'
     AND (xpath('/row/n/text()', query_to_xml('SELECT count(*) AS n FROM dpg_catalog.read_public_search(''BONCAU'', ARRAY[''bon'', ''cau''], 24) s', false, true, '')))[1]::text = '24'
  FROM pg_catalog.pg_proc p WHERE p.oid = to_regprocedure('dpg_catalog.read_public_search(text,text[],integer)')
), false) AS ok;
