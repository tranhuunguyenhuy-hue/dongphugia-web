-- Ready when the function is absent (Production), or present with exactly the reviewed body, owner, options and result (TEST, where
-- test-search-candidates already installed it); any other definition is drift. Public reader still on the view only, never the base tables.
SELECT coalesce((
  SELECT md5(p.prosrc) = 'f3168b2a45d07609cddc73f5b36667e2' AND p.prosecdef AND p.provolatile = 's'
     AND pg_get_userbyid(p.proowner) = 'postgres' AND p.proconfig = ARRAY['search_path=pg_catalog, pg_temp']
     AND pg_get_function_result(p.oid) = 'TABLE(sku_id bigint, product_id bigint, brand text, mfr_code text, name text, type48 text, option_label text, price numeric, list_price numeric, can_buy boolean, can_quote boolean, image_url text, image_state text, market text, sale_price numeric, price_basis text, can_index boolean, exact boolean)'
  FROM pg_catalog.pg_proc p WHERE p.oid = to_regprocedure('dpg_catalog.read_public_search(text,text[],integer)')
), true)
   AND has_table_privilege('dpg_catalog_ro', 'dpg_catalog.public_option', 'SELECT')
   AND NOT has_table_privilege('dpg_catalog_ro', 'dpg_catalog.code', 'SELECT')
   AND NOT has_table_privilege('dpg_catalog_ro', 'dpg_catalog.product', 'SELECT') AS ok;
