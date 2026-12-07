-- Removes exactly the ORDER BY term and inner column added by step hero-order (views rewritten from their current definition).
DO $hero$
DECLARE v text;
BEGIN
  v := pg_get_viewdef('dpg_catalog.public_option'::regclass);
  v := regexp_replace(regexp_replace(v, ', \(d\.selection_reason ~ ''\^legacy:\[0-9\]\+:000\$''::text\) DESC', ''), 'm\.source,\s*m\.selection_reason,', 'm.source,');
  EXECUTE 'CREATE OR REPLACE VIEW dpg_catalog.public_option WITH (security_barrier = true) AS ' || v;
  v := pg_get_viewdef('dpg_catalog.public_display_option'::regclass);
  v := regexp_replace(regexp_replace(v, ', \(d\.selection_reason ~ ''\^legacy:\[0-9\]\+:000\$''::text\) DESC', ''), 'm\.source,\s*m\.selection_reason,', 'm.source,');
  EXECUTE 'CREATE OR REPLACE VIEW dpg_catalog.public_display_option WITH (security_barrier = true) AS ' || v;
END
$hero$;
