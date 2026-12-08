-- #670 PDP documents (Owner-approved 7497463758, PM GO 7498700582). TEST only.
-- Legacy product documents (PDF/CAD/images) of TOTO/INAX, keyed by the legacy product id. No public access to the table:
-- the public reader gets only the SECURITY DEFINER function below (EXECUTE for dpg_catalog_ro only), which returns the PUBLIC documents of
-- options that are visible in public_option / public_display_option and whose legacy link is EXACT (never an adapter or review link).
CREATE TABLE dpg_catalog.legacy_document (
  legacy_document_id bigint PRIMARY KEY,
  legacy_product_id bigint NOT NULL,
  title text NOT NULL CHECK (btrim(title) <> ''),
  url text NOT NULL,
  doc_type text NOT NULL CHECK (doc_type IN ('pdf', 'cad', 'image')),
  file_ext text,
  sort_order integer NOT NULL,
  state text NOT NULL CHECK (state IN ('public', 'price_list', 'not_https')),
  source jsonb NOT NULL CHECK (jsonb_typeof(source) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (state <> 'public' OR url ~ '^https://')
);
CREATE INDEX legacy_document_product_idx ON dpg_catalog.legacy_document (legacy_product_id, sort_order);
REVOKE ALL ON dpg_catalog.legacy_document FROM PUBLIC;

CREATE FUNCTION dpg_catalog.read_public_documents(p_sku_ids bigint[])
RETURNS TABLE(sku_id bigint, title text, url text, doc_type text, sort_order integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog' AS $f$
  SELECT x.sku_id, x.title, x.url, x.doc_type, x.sort_order FROM (
    SELECT DISTINCT ON (l.sku_id, d.url) l.sku_id, d.title, d.url, d.doc_type, d.sort_order, d.legacy_product_id, d.legacy_document_id
    FROM dpg_catalog.legacy_link l
    JOIN dpg_catalog.legacy_document d ON d.legacy_product_id = l.legacy_product_id AND d.state = 'public'
    WHERE l.sku_id = ANY (p_sku_ids[1:20]) AND l.match = 'exact'
      AND (EXISTS (SELECT 1 FROM dpg_catalog.public_option o WHERE o.sku_id = l.sku_id)
        OR EXISTS (SELECT 1 FROM dpg_catalog.public_display_option g WHERE g.sku_id = l.sku_id))
    ORDER BY l.sku_id, d.url, d.sort_order, d.legacy_document_id
  ) x
  ORDER BY x.sku_id, x.legacy_product_id, x.sort_order, x.legacy_document_id
  LIMIT 300
$f$;
REVOKE ALL ON FUNCTION dpg_catalog.read_public_documents(bigint[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION dpg_catalog.read_public_documents(bigint[]) TO dpg_catalog_ro;
