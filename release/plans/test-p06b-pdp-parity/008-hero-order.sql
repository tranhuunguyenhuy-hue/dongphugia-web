-- #670 PDP UAT recovery (hero): the hero of a public or information-only option prefers, after a verified graded listing derivative, the image the
-- legacy PDP used as its primary (media.selection_reason = legacy:<legacy id>:000, written with the gallery restoration). Nothing else changes:
-- same columns, same filters, same grants; the views are rewritten from their own current definition (one ORDER BY term and one inner column).
DO $hero$
DECLARE
  v text;
  o_old text := 'ORDER BY (d.status = ''selected''::text) DESC, ((d.kind = ''listing_derivative''::text) AND (d.hero_grade IS NOT NULL)) DESC, (d.sku_id IS NOT NULL) DESC';
  o_new text := 'ORDER BY (d.status = ''selected''::text) DESC, ((d.kind = ''listing_derivative''::text) AND (d.hero_grade IS NOT NULL)) DESC, (d.selection_reason ~ ''^legacy:[0-9]+:000$''::text) DESC, (d.sku_id IS NOT NULL) DESC';
  d_old text := 'ORDER BY (d.status = ''selected''::text) DESC, (d.sku_id IS NOT NULL) DESC';
  d_new text := 'ORDER BY (d.status = ''selected''::text) DESC, (d.selection_reason ~ ''^legacy:[0-9]+:000$''::text) DESC, (d.sku_id IS NOT NULL) DESC';
BEGIN
  v := pg_get_viewdef('dpg_catalog.public_option'::regclass);
  IF (length(v) - length(replace(v, o_old, ''))) / length(o_old) <> 1 OR (length(v) - length(replace(v, 'm.source,', ''))) / length('m.source,') <> 1 THEN
    RAISE EXCEPTION 'HERO_ORDER_BASE_MISMATCH public_option';
  END IF;
  v := replace(replace(v, o_old, o_new), 'm.source,', 'm.source, m.selection_reason,');
  EXECUTE 'CREATE OR REPLACE VIEW dpg_catalog.public_option WITH (security_barrier = true) AS ' || v;
  v := pg_get_viewdef('dpg_catalog.public_display_option'::regclass);
  IF (length(v) - length(replace(v, d_old, ''))) / length(d_old) <> 1 OR (length(v) - length(replace(v, 'm.source,', ''))) / length('m.source,') <> 1 THEN
    RAISE EXCEPTION 'HERO_ORDER_BASE_MISMATCH public_display_option';
  END IF;
  v := replace(replace(v, d_old, d_new), 'm.source,', 'm.source, m.selection_reason,');
  EXECUTE 'CREATE OR REPLACE VIEW dpg_catalog.public_display_option WITH (security_barrier = true) AS ' || v;
END
$hero$;
